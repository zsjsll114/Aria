import { test } from 'node:test';
import assert from 'node:assert/strict';

const engine = await import('../../web/src/core/roamingEngine.js');
const api = await import('../../web/src/services/roamingApi.js');
const musicApi = await import('../../web/src/services/musicApi.js');
const hooks = await import('../../web/src/services/selfhostPlayHooks.js');

const {
    ROAMING_WINDOW,
    RECENT_TTL_MS,
    EARLY_SKIP_THRESHOLD_SEC,
    applyDislikeFeedback,
    applyLikeFeedback,
    applyListenOutcome,
    createEmptyFeedbackStore,
    evaluateRoamingBuffer,
    getRoamingChannel,
    listRoamingChannels,
    normalizeRoamingPrefs,
    parseFeedbackStore,
    rankRoamingCandidates,
    recordRecentPlayed,
    roamTrackSignature,
    toRoamingQueueTrack,
    trimRoamingQueueWindow,
} = engine;

const {
    fetchRoamingCandidatesBatch,
    parseAiDjCurations,
    syncRoamingFeedbackToPlatform,
} = api;

/* ==================== 1. 频道目录与配置归一化 ==================== */

test('频道与设置归一化：非法输入安全回落，seed 频道不进常规面板列表', () => {
    assert.equal(getRoamingChannel('unknown').id, 'free');
    assert.equal(getRoamingChannel('night').shortLabel, '深夜');
    assert.equal(getRoamingChannel('seed').isSeedChannel, true);

    const regular = listRoamingChannels(false);
    assert.equal(regular.some((c) => c.id === 'seed'), false);
    assert.equal(regular.length, 7);
    assert.equal(listRoamingChannels(true).length, 8);

    const prefs = normalizeRoamingPrefs({
        defaultChannel: 'bad',
        exploreLevel: 'hack',
        autoStartOnEmpty: 1,
        syncPlatformFeedback: false,
    });
    assert.equal(prefs.defaultChannel, 'free');
    assert.equal(prefs.exploreLevel, 'balanced');
    assert.equal(prefs.autoStartOnEmpty, true);
    assert.equal(prefs.syncPlatformFeedback, false);
});

/* ==================== 2. 跨平台指纹去重与歌手打散 ==================== */

test('跨平台指纹：同歌手同歌不同后缀变体（Live / Remix）命中同一语义键', () => {
    const a = { title: '晴天', artist: '周杰伦', source: 'netease', id: '186016' };
    const b = { song: '晴天 (Live)', singer: '周杰伦', source: 'qq', mid: '0039MnYb0qxYhV', id: '97773' };
    const sigA = roamTrackSignature(a);
    const sigB = roamTrackSignature(b);
    assert.notEqual(sigA.identityKey, sigB.identityKey);
    assert.equal(sigA.semanticKey, sigB.semanticKey);
});

test('重排与去重：剔除 24h 已播曲、同队列已存在曲、以及跨平台重名同曲', () => {
    const now = 1_700_000_000_000;
    const store = createEmptyFeedbackStore();
    recordRecentPlayed(store, { title: '晴天', artist: '周杰伦', source: 'netease', id: '101' }, now - 3600_000);

    const candidates = [
        { title: '晴天 (Live)', artist: '周杰伦', source: 'qq', mid: 'QQ01', id: 'QQ01', roamBaseScore: 9 },
        { title: '红模仿', artist: '周杰伦', source: 'netease', id: '202', roamBaseScore: 8 },
        { title: '稻香', artist: '周杰伦', source: 'netease', id: '303', roamBaseScore: 7 },
    ];
    const existing = [{ title: '红模仿', artist: '周杰伦', source: 'netease', id: '202' }];

    const ranked = rankRoamingCandidates(candidates, {
        channelId: 'free',
        feedbackStore: store,
        existingQueue: existing,
        now,
        rng: () => 0.1,
    });

    assert.equal(ranked.length, 1);
    assert.equal(ranked[0].id, '303');
});

test('歌手打散：不同歌手交替排列，不在相邻位连续刷屏同一人', () => {
    const candidates = [
        { title: 'A1', artist: '歌手甲', source: 'netease', id: '1', roamBaseScore: 10 },
        { title: 'A2', artist: '歌手甲', source: 'netease', id: '2', roamBaseScore: 9.8 },
        { title: 'A3', artist: '歌手甲', source: 'netease', id: '3', roamBaseScore: 9.5 },
        { title: 'B1', artist: '歌手乙', source: 'netease', id: '4', roamBaseScore: 7 },
        { title: 'C1', artist: '歌手丙', source: 'netease', id: '5', roamBaseScore: 6.5 },
        { title: 'D1', artist: '歌手丁', source: 'netease', id: '6', roamBaseScore: 6.0 },
    ];

    const ranked = rankRoamingCandidates(candidates, {
        channelId: 'familiar',
        exploreLevel: 'conservative',
        limit: 5,
        rng: () => 0,
    });

    assert.equal(ranked[0].artist, '歌手甲');
    assert.notEqual(ranked[1].artist, '歌手甲');
    assert.notEqual(ranked[2].artist, '歌手甲');
    assert.notEqual(ranked[3].artist, '歌手甲');
});

/* ==================== 3. 喜欢 / 不喜欢 / 早跳 / 失败隔离学习 ==================== */

test('反馈学习：第 1 次不喜欢仅拉黑歌与降权，第 2 次触发艺人 7 天冷却；红心清除冷却', () => {
    const now = 1_700_000_000_000;
    const store = createEmptyFeedbackStore();

    const t1 = { title: '歌1', artist: '某某', source: 'netease', id: '11' };
    const t2 = { title: '歌2', artist: '某某', source: 'netease', id: '12' };
    const t3 = { title: '歌3', artist: '某某', source: 'netease', id: '13' };
    const good = { title: '好歌', artist: '另一位', source: 'netease', id: '21' };

    const r1 = applyDislikeFeedback(store, t1, now);
    assert.equal(r1.artistMuted, false);
    const r2 = applyDislikeFeedback(store, t2, now + 1000);
    assert.equal(r2.artistMuted, true);
    assert.ok(store.artistAffinity['某某'].mutedUntil > now);

    const ranked = rankRoamingCandidates([t1, t2, t3, good], {
        feedbackStore: store,
        now: now + 2000,
        rng: () => 0,
    });
    assert.deepEqual(ranked.map((x) => x.id), ['21'], '冷却中的艺人曲目应让位给正常候选');

    applyLikeFeedback(store, t3, now + 3000);
    assert.equal(store.artistAffinity['某某'].mutedUntil, 0);
    assert.ok(store.artistAffinity['某某'].score > 0);
});

test('隐式听歌反馈：完播加分并归零早跳，连跳 2 首早跳触发口味转向，报错不惩罚口味', () => {
    const now = 1_700_000_000_000;
    const store = createEmptyFeedbackStore();
    const tr = { title: '测试曲', artist: '测试艺人', source: 'qq', mid: 'M1', id: '1' };

    // 取链或播放故障跳过：完全中性，不扣艺人分
    const errRes = applyListenOutcome(store, {
        track: tr,
        listenedSec: 2,
        durationSec: 180,
        reason: 'error',
        currentStreak: 1,
        now,
    });
    assert.equal(errRes.kind, 'neutral');
    assert.equal(store.artistAffinity['测试艺人'], undefined);

    // 2 次手动早跳（<25s 且总长 >= 45s）
    const s1 = applyListenOutcome(store, {
        track: tr,
        listenedSec: EARLY_SKIP_THRESHOLD_SEC - 5,
        durationSec: 200,
        reason: 'manual-skip',
        currentStreak: 0,
        now,
    });
    assert.equal(s1.kind, 'early-skip');
    assert.equal(s1.shouldPivotTaste, false);

    const s2 = applyListenOutcome(store, {
        track: tr,
        listenedSec: 10,
        durationSec: 200,
        reason: 'manual-skip',
        currentStreak: s1.nextEarlySkipStreak,
        now: now + 1000,
    });
    assert.equal(s2.kind, 'early-skip');
    assert.equal(s2.nextEarlySkipStreak, 2);
    assert.equal(s2.shouldPivotTaste, true);
    assert.equal(store.artistAffinity['测试艺人'].score, -3);

    // 完播重置连跳
    const done = applyListenOutcome(store, {
        track: tr,
        listenedSec: 160,
        durationSec: 200,
        reason: 'ended',
        currentStreak: s2.nextEarlySkipStreak,
        now: now + 2000,
    });
    assert.equal(done.kind, 'complete');
    assert.equal(done.nextEarlySkipStreak, 0);
});

test('滑动窗口裁剪与反序列化：24h 过期历史自动淘汰，队列历史超出 5 首时前裁', () => {
    const now = 1_700_000_000_000;
    const parsed = parseFeedbackStore(JSON.stringify({
        version: 1,
        recentPlayed: [
            { key: 'netease:old', ts: now - RECENT_TTL_MS - 1000 },
            { key: 'netease:fresh', ts: now - 1000 },
        ],
    }), now);
    assert.deepEqual(parsed.recentPlayed.map((x) => x.key), ['netease:fresh']);

    const queue = Array.from({ length: 12 }, (_, i) => toRoamingQueueTrack({ title: `S${i}`, artist: `A${i}`, id: `${i}`, source: 'netease' }));
    const trimmed = trimRoamingQueueWindow(queue, 8, ROAMING_WINDOW.maxHistory);
    assert.equal(trimmed.trimmed, 3);
    assert.equal(trimmed.currentIndex, 5);
    assert.equal(trimmed.queue.length, 9);
    assert.equal(trimmed.queue[trimmed.currentIndex].title, 'S8');

    const bufEval = evaluateRoamingBuffer(trimmed.queue.length, trimmed.currentIndex, 3);
    assert.equal(bufEval.remainingAhead, 3);
    assert.equal(bufEval.needsRefill, true);

    const legacyMsTrack = toRoamingQueueTrack({ title: '毫秒歌', artist: '歌手', id: '888', source: 'netease', duration: 240000 });
    assert.equal(legacyMsTrack.interval, 240);
    assert.equal(legacyMsTrack.duration, 240);
});

/* ==================== 4. AI DJ 解析与三平台接口适配（Mock fetch） ==================== */

test('AI DJ 回复解析：支持裸 JSON / 代码围栏 / 混杂说明与数量夹取', () => {
    const raw = '当然，试试这几首：\n```json\n[{"title":"夜空中最亮的星","artist":"逃跑计划","reason":"夜色民谣"}]\n```\n希望你喜欢！';
    const picks = parseAiDjCurations(raw);
    assert.equal(picks.length, 1);
    assert.equal(picks[0].title, '夜空中最亮的星');
    assert.equal(picks[0].reason, '夜色民谣');
    assert.deepEqual(parseAiDjCurations('无法解析的非数组文本'), []);
});

test('roamingApi 多源适配器：完整归一化网易/酷狗青年卡/酷狗相似与 QQ 500003 熔断降级', async () => {
    const origFetch = globalThis.fetch;
    const origStorage = globalThis.localStorage;
    /** @type {string[]} */
    const seenUrls = [];

    const mockStorageData = new Map([
        ['selfhost_prefs', JSON.stringify({ enabled: { netease: true, kugou: true, qq: true } })],
    ]);
    // @ts-ignore 单元测试临时替身
    globalThis.localStorage = {
        getItem: (k) => mockStorageData.get(k) ?? null,
        setItem: (k, v) => { mockStorageData.set(k, String(v)); },
    };

    // @ts-ignore 单元测试模拟各端探测所得真实载荷形状
    globalThis.fetch = async (url) => {
        const u = String(url);
        seenUrls.push(u);
        const mkRes = (body, ok = true) => ({
            ok,
            status: ok ? 200 : 500,
            json: async () => body,
        });
        if (u === '/api/selfhost/status') {
            return mkRes({
                netease: { alive: true, loggedIn: true },
                kugou: { alive: true, loggedIn: true },
                qq: { alive: true, loggedIn: true },
            });
        }
        if (u.includes('/api/selfhost/netease/proxy')) {
            if (u.includes('fm_trash') || u.includes('%2Ffm_trash')) {
                return mkRes({ code: 200 });
            }
            return mkRes({
                code: 200,
                data: [
                    {
                        id: 9001,
                        name: '网易测试曲',
                        duration: 215000,
                        fmRecReason: '你可能喜欢的独立流行',
                        artists: [{ name: '网易歌手' }],
                        album: { name: '测试辑', picUrl: 'https://p1.example.com/a.jpg' },
                    },
                ],
            });
        }
        if (u.includes('/api/selfhost/kugou/proxy')) {
            if (u.includes('top%2Fcard%2Fyouth') || u.includes('card_id')) {
                return mkRes({
                    status: 1,
                    data: {
                        song_list: [{
                            hash: 'carditemid',
                            ori_audio_name: '镜中花',
                            suffix_audio_name: '(Live)',
                            author_name: '酷狗青年歌手',
                            album_audio_id: 431702772,
                            cover_pic: 'https://kg.example.com/cover.jpg',
                            audio_info: { hash: 'AUDIOHASH123', hash_320: 'AUDIOHASH320', timelength: 180000 },
                            album_info: { album_name: '青年辑', sizable_cover: 'https://kg.example.com/{size}/x.jpg' },
                        }],
                    },
                });
            }
            return mkRes({
                status: 1,
                data: {
                    song_list: [{
                        hash: 'KGFMHASH1',
                        songname: '酷狗FM测试曲',
                        author_name: '林俊杰',
                        time_length: 225,
                        sizable_cover: 'https://kg.example.com/{size}/fm.jpg',
                    }],
                },
            });
        }
        if (u.includes('/api/selfhost/qq/proxy')) {
            if (u.includes('getPrivateFM')) {
                return mkRes({ response: { code: 0, fm: { code: 500003, subcode: 860100005 } } });
            }
            if (u.includes('getNewSongs')) {
                return mkRes({
                    response: {
                        code: 0,
                        new_song: {
                            data: {
                                songlist: [{
                                    id: 7788,
                                    mid: 'QQMID7788',
                                    title: 'QQ新歌测试',
                                    singer: [{ name: 'QQ歌手' }],
                                    album: { name: 'QQ辑', pmid: 'PMID77' },
                                    interval: 210,
                                }],
                            },
                        },
                    },
                });
            }
        }
        return mkRes({});
    };

    try {
        const res = await fetchRoamingCandidatesBatch({ channelId: 'free', likedArtists: ['林俊杰'] });
        assert.ok(res.sourcesUsed.includes('netease'));
        assert.ok(res.sourcesUsed.includes('kugou'));
        assert.ok(res.sourcesUsed.includes('qq'));

        const ne = res.candidates.find((c) => c.source === 'netease');
        assert.equal(ne.roamReason, '你可能喜欢的独立流行');
        assert.equal(ne.interval, 215);
        assert.equal(ne.duration, 215);

        const kg = res.candidates.find((c) => c.source === 'kugou');
        assert.equal(kg.hash, 'KGFMHASH1');
        assert.equal(kg.interval, 225);
        assert.equal(kg.duration, 225);

        const qq = res.candidates.find((c) => c.source === 'qq');
        assert.equal(qq.mid, 'QQMID7788');
        assert.equal(qq.interval, 210);

        // 再探 explore（会经过酷狗 /top/card/youth：应取出 audio_info.hash_320 与拼接标题，且时长为秒）
        const expRes = await fetchRoamingCandidatesBatch({ channelId: 'explore' });
        const youth = expRes.candidates.find((c) => c.title === '镜中花 (Live)');
        assert.ok(youth);
        assert.equal(youth.hash, 'AUDIOHASH320');
        assert.equal(youth.albumAudioId, '431702772');
        assert.equal(youth.interval, 180);
        assert.equal(youth.duration, 180);

        // 反馈同步：不喜欢网易曲目触发 /fm_trash
        await syncRoamingFeedbackToPlatform('dislike', { source: 'netease', id: '9001' }, { listenedSec: 18 });
        assert.ok(seenUrls.some((u) => u.includes('%2Ffm_trash%3Fid%3D9001%26time%3D18')));

        // 同一会话内再次请求 QQ free 应跳过已确认 500003 的 getPrivateFM
        const beforeCount = seenUrls.filter((u) => u.includes('getPrivateFM')).length;
        await fetchRoamingCandidatesBatch({ channelId: 'free' });
        const afterCount = seenUrls.filter((u) => u.includes('getPrivateFM')).length;
        assert.equal(afterCount, beforeCount);
    } finally {
        globalThis.fetch = origFetch;
        // @ts-ignore restore
        globalThis.localStorage = origStorage;
    }
});

test('跨源急救与播前加权：vkeys 离线时 QQ 自建搜索取链救援 + 网易免费曲优先于付费锁曲', async () => {
    const origFetch = globalThis.fetch;
    const origStorage = globalThis.localStorage;
    // @ts-ignore 单元测试临时替身
    globalThis.localStorage = { getItem: () => null, setItem: () => {} };

    // @ts-ignore Mock：vkeys 返回 500，自建 QQ 与网易正常
    globalThis.fetch = async (url) => {
        const u = String(url);
        const mkRes = (body, ok = true) => ({
            ok,
            status: ok ? 200 : 500,
            json: async () => body,
        });
        if (u === '/api/selfhost/status') {
            return mkRes({
                netease: { alive: true, loggedIn: false },
                kugou: { alive: false, loggedIn: false },
                qq: { alive: true, loggedIn: true },
            });
        }
        if (u.includes('/api/selfhost/qq/proxy') && u.includes('getSearchByKey')) {
            return mkRes({
                response: {
                    data: {
                        song: {
                            list: [{
                                songid: 5511,
                                songmid: '00RESCUE1',
                                songname: '悬溺',
                                singer: [{ name: '葛东琪' }],
                                interval: 197,
                            }],
                        },
                    },
                },
            });
        }
        if (u.includes('/api/selfhost/netease/proxy')) {
            return mkRes({
                code: 200,
                data: [
                    {
                        id: 8001,
                        name: '付费锁曲',
                        dt: 200000,
                        fee: 1,
                        privilege: { fee: 1, pl: 0 },
                        ar: [{ name: '艺人A' }],
                    },
                    {
                        id: 8002,
                        name: '免费可播曲',
                        dt: 195000,
                        fee: 8,
                        privilege: { fee: 8, pl: 320000 },
                        ar: [{ name: '艺人B' }],
                    },
                ],
            });
        }
        if (u.includes('vkeys.cn')) {
            return mkRes({ code: 500 }, false);
        }
        return mkRes({}, false);
    };

    try {
        hooks.registerSelfhostPlayHooks({
            qq: async (mid) => `https://selfhost.qq.local/${mid}.mp3`,
        });

        // 1) fetchSameSongUrlFrom('tencent', ...) 在 vkeys 500 时仍走自建搜歌与取链成功
        const hit = await musicApi.fetchSameSongUrlFrom('tencent', '悬溺', '葛东琪');
        assert.ok(hit);
        assert.equal(hit.provider, 'selfhostQQ');
        assert.equal(hit.mid, '00RESCUE1');
        assert.equal(hit.url, 'https://selfhost.qq.local/00RESCUE1.mp3');

        // 2) seed 模式可透过自建搜索召回并保留秒级时长
        const batch = await fetchRoamingCandidatesBatch({
            channelId: 'seed',
            seedTrack: { title: '悬溺', artist: '葛东琪', source: 'kugou', id: 'X' },
        });
        const qqSeed = batch.candidates.find((c) => c.mid === '00RESCUE1');
        assert.ok(qqSeed);
        assert.equal(qqSeed.interval, 197);
        assert.equal(qqSeed.duration, 197);

        // 3) 网易可播曲 roamBaseScore 高于明确 pl=0 的付费锁曲
        // @ts-ignore 临时开启 netease 开关
        globalThis.localStorage = {
            getItem: (k) => (k === 'selfhost_prefs' ? JSON.stringify({ enabled: { netease: true, kugou: false, qq: true } }) : null),
            setItem: () => {},
        };
        const neBatch = await fetchRoamingCandidatesBatch({ channelId: 'free' });
        const paid = neBatch.candidates.find((c) => c.id === '8001');
        const free = neBatch.candidates.find((c) => c.id === '8002');
        assert.ok(paid && free);
        assert.ok(free.roamBaseScore > paid.roamBaseScore);
        assert.equal(free.interval, 195);
    } finally {
        hooks.resetSelfhostPlayHooks();
        globalThis.fetch = origFetch;
        // @ts-ignore restore
        globalThis.localStorage = origStorage;
    }
});
