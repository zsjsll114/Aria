import test from 'node:test';
import assert from 'node:assert/strict';
import {
    detectChorusFromLyrics,
    fuseChorusSources,
    parseKugouClimax,
    parseNeteaseChorus,
    snapChorusToLyricBoundaries,
} from '../../web/src/core/chorusFusion.js';

test('parseNeteaseChorus extracts valid millisecond chorus ranges', () => {
    const segs = parseNeteaseChorus({
        code: 200,
        chorus: [
            { startTime: 62000, endTime: 94000 },
            { startTime: 148000, endTime: 181000 },
        ],
    }, 220);
    assert.equal(segs.length, 2);
    assert.equal(segs[0].start, 62);
    assert.equal(segs[0].end, 94);
    assert.equal(segs[0].source, 'selfhost-netease');
    assert.equal(segs[1].start, 148);
    assert.equal(segs[1].end, 181);
});

test('parseKugouClimax extracts start_time + timelength intervals', () => {
    const segs = parseKugouClimax({
        status: 1,
        data: [
            { start_time: '58000', timelength: '30000' },
        ],
    }, 210);
    assert.equal(segs.length, 1);
    assert.equal(segs[0].start, 58);
    assert.equal(segs[0].end, 88);
    assert.equal(segs[0].source, 'selfhost-kugou');
});

test('detectChorusFromLyrics detects repeated chorus stanzas accurately', () => {
    const lyrics = [
        { time: 10, text: '窗外下着微凉的小雨' },
        { time: 15, text: '路灯拉长了孤单的身影' },
        { time: 20, text: '翻开旧日记泛黄的书页' },
        // Chorus 1 (50s..74s)
        { time: 50, text: '如果时间能够倒流回到那天' },
        { time: 56, text: '我一定会紧紧握住你的双手' },
        { time: 62, text: '哪怕世界崩塌也不再放开' },
        { time: 68, text: '让星光照亮我们走过的路口' },
        // Verse 2
        { time: 85, text: '咖啡杯里还留着昨夜余温' },
        { time: 92, text: '城市喧嚣里只听见心跳声' },
        // Chorus 2 (120s..144s)
        { time: 120, text: '如果时间能够倒流回到那天' },
        { time: 126, text: '我一定会紧紧握住你的双手' },
        { time: 132, text: '哪怕世界崩塌也不再放开' },
        { time: 138, text: '让星光照亮我们走过的路口' },
        { time: 150, text: '终章淡出' },
    ];
    const segs = detectChorusFromLyrics(lyrics, 180);
    assert.ok(segs.length >= 2, `expected >= 2 chorus segments, got ${segs.length}`);
    assert.ok(Math.abs(segs[0].start - 50) <= 1, `expected first chorus around 50s, got ${segs[0].start}`);
    assert.ok(Math.abs(segs[1].start - 120) <= 1, `expected second chorus around 120s, got ${segs[1].start}`);
});

test('snapChorusToLyricBoundaries snaps chorus start to nearest lyric line start within ±1.8s', () => {
    const lyrics = [
        { time: 49.4, text: '副歌起句' },
        { time: 80.5, text: '副歌收尾' },
    ];
    const snapped = snapChorusToLyricBoundaries(
        [{ start: 50.6, end: 79.3, confidence: 0.8, source: 'acoustic' }],
        lyrics,
    );
    assert.equal(snapped.length, 1);
    assert.equal(snapped[0].start, 49.4);
    assert.equal(snapped[0].end, 79.3);
});

test('fuseChorusSources prioritizes selfhost official, then lyric+acoustic fusion', () => {
    const official = fuseChorusSources({
        selfhostSegments: [{ start: 60, end: 90, confidence: 0.96, source: 'selfhost-netease' }],
        lyricSegments: [{ start: 58, end: 88, confidence: 0.85, source: 'lyrics-repetition' }],
        acousticSegments: [{ start: 55, end: 85, confidence: 0.72, source: 'acoustic' }],
        durationSec: 220,
    });
    assert.equal(official.source, 'selfhost-netease');
    assert.equal(official.segments[0].start, 60);

    const fused = fuseChorusSources({
        selfhostSegments: [],
        lyricSegments: [{ start: 52, end: 82, confidence: 0.86, source: 'lyrics-repetition' }],
        acousticSegments: [{ start: 54, end: 84, confidence: 0.78, source: 'acoustic' }],
        durationSec: 210,
    });
    assert.equal(fused.source, 'lyrics+acoustic');
    assert.ok(fused.segments.length >= 1);
    assert.ok(fused.segments[0].confidence >= 0.9);
});
