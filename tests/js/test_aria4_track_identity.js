import assert from 'node:assert/strict';
import {
    canonicalTrackIdentity,
    createTrackIdentityStore,
    extractVersionTag,
    groupRelatedVersions,
    normalizeBaseTitle,
    normalizePrimaryArtist,
} from '../../web/src/core/library/trackIdentity.js';

function makeMemoryStorage() {
    const map = new Map();
    return {
        getItem(k) { return map.has(k) ? map.get(k) : null; },
        setItem(k, v) { map.set(k, String(v)); },
        removeItem(k) { map.delete(k); },
    };
}

/* 1. 版本识别与规范身份：同歌跨源统一，但 Live / Cover / Remix / Remaster 严格区隔 */
const studioQQ = canonicalTrackIdentity({ title: '三人游', artist: '方大同', source: 'tencent', mid: '001' });
const studioNetease = canonicalTrackIdentity({ title: '三人游', artist: '方大同 / Khalil Fong', source: 'netease', id: '100' });
const studioLocal = canonicalTrackIdentity({ title: '三人游 (Official)', artist: '方大同', source: 'local' });
const liveVer = canonicalTrackIdentity({ title: '三人游 (Live)', artist: '方大同', source: 'tencent', mid: '002' });
const coverVer = canonicalTrackIdentity({ title: '三人游 (翻唱)', artist: '方大同', source: 'netease', id: '101' });
const remixVer = canonicalTrackIdentity({ title: '三人游 - DJ Remix', artist: '方大同', source: 'kugou', id: '102' });

assert.equal(studioQQ.key, studioNetease.key, 'QQ 与网易云原版应共享同一规范身份');
assert.equal(studioQQ.key, studioLocal.key, '本地无损原版与在线原版应共享同一规范身份');
assert.notEqual(studioQQ.key, liveVer.key, 'Live 版本不得与原版混淆');
assert.notEqual(studioQQ.key, coverVer.key, '翻唱版本不得与原版混淆');
assert.notEqual(studioQQ.key, remixVer.key, 'Remix 版本不得与原版混淆');
assert.equal(studioQQ.workKey, liveVer.workKey, '同一首歌的原版与 Live 应归入同一作品组');
assert.equal(liveVer.displayVersion, 'Live');
assert.equal(extractVersionTag('晴天 (2024 Remastered)').tag, 'remaster');
assert.equal(normalizeBaseTitle('Love Story (Taylor’s Version) - Live'), 'lovestorytaylorsversion');
assert.equal(normalizePrimaryArtist('周杰伦 / 费玉清'), '周杰伦');

/* 2. 跨源版本分组 */
const groups = groupRelatedVersions([
    { title: '三人游', artist: '方大同', source: 'local', url: '/local/1.flac' },
    { title: '三人游', artist: '方大同', source: 'tencent', mid: '001' },
    { title: '三人游', artist: '方大同', source: 'netease', id: '100' },
    { title: '三人游 (Live)', artist: '方大同', source: 'tencent', mid: '002' },
    { title: '爱爱爱', artist: '方大同', source: 'netease', id: '200' },
]);
assert.equal(groups.length, 2, '应聚合成 2 组独立作品');
const sry = groups.find((g) => g.baseTitle === '三人游');
assert.ok(sry, '应找到三人游作品组');
assert.equal(sry.sources.length, 3, '同版本应聚合本地+QQ+网易云 3 个音源');
assert.equal(sry.versions.length, 1, 'Live 版本应单独列在 versions 中');
assert.equal(sry.versions[0]._versionLabel, 'Live');

/* 3. Folia 式独立元数据覆写存储（独立修改封面、歌词源，互不破坏，支持一键恢复） */
const store = createTrackIdentityStore(makeMemoryStorage());
const localTrack = { title: '三人游', artist: '方大同', source: 'local' };
const qqTrack = { title: '三人游', artist: '方大同', source: 'tencent', mid: '001' };

assert.equal(store.getOverride(localTrack), null);
store.saveOverride(localTrack, { cover: 'https://example.com/orange-moon.jpg', matchedFrom: 'netease' });
assert.equal(store.getOverride(localTrack)?.cover, 'https://example.com/orange-moon.jpg');
/* 同规范身份的跨源曲目也能自动继承规范级元数据 */
assert.equal(store.getOverride(qqTrack)?.cover, 'https://example.com/orange-moon.jpg');

/* 追加独立的歌词源覆写，不能把之前保存的封面冲掉 */
store.saveOverride(localTrack, { lyricSource: 'kugou' });
const merged = store.getOverride(localTrack);
assert.equal(merged?.cover, 'https://example.com/orange-moon.jpg');
assert.equal(merged?.lyricSource, 'kugou');
assert.equal(store.listOverrides().length, 1);

/* Live 版绝不误用原版的元数据覆写 */
assert.equal(store.getOverride({ title: '三人游 (Live)', artist: '方大同', source: 'tencent', mid: '002' }), null);

/* 一键恢复原始元数据 */
assert.equal(store.clearOverride(localTrack), true);
assert.equal(store.getOverride(localTrack), null);
assert.equal(store.listOverrides().length, 0);

console.log('[OK] test_aria4_track_identity passed');
