import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
    computeLineAcousticProfile,
    inspectLyricsContent,
    isInstrumentalTrack,
    modulateEmotionWordsWithSpectrum,
} from '../../web/src/core/spectralEmotion.js';
import {
    compactChorusSegments,
    fuseChorusSources,
    parseKugouClimax,
    refineChorusWithSpectrum,
} from '../../web/src/core/chorusFusion.js';
import { buildSpectralProfile } from '../../web/src/core/chorusDetector.js';
import { parseNeteaseYrc } from '../../web/src/parsers/yrcParser.js';

const REPO = path.resolve(import.meta.dirname, '../..');

/* ==================== 1. 增强纯音乐检测 ==================== */

test('isInstrumentalTrack catches strong instrumental/accompaniment titles even with stray lyrics', () => {
    const vocalLyrics = [
        { start: 10000, text: '风那么冷 吹得我的心好疼' },
        { start: 15000, text: '雪花纷飞 飘到眼里成了眼泪' },
        { start: 20000, text: '心那么空 这个冬天没能相拥' },
        { start: 25000, text: '你的身影 我从黑夜盼到天明' },
    ];
    for (const title of [
        '风那么冷 (伴奏)',
        '夜的钢琴曲五 (纯音乐)',
        'Lemon (Off Vocal)',
        'River Flows in You (Instrumental)',
        '千本桜 (カラオケ)',
        '晴天 [Inst.]',
    ]) {
        const res = isInstrumentalTrack({ songData: { title }, lyrics: vocalLyrics });
        assert.equal(res.isInstrumental, true, `应识别为纯音乐/伴奏: ${title}`);
    }
});

test('isInstrumentalTrack catches instrumental notices, credit-only lyrics, and sparse placeholders', () => {
    const noticeLyrics = [
        { start: 0, text: '作词：张三' },
        { start: 2000, text: '作曲：李四' },
        { start: 5000, text: '纯音乐，请欣赏' },
    ];
    assert.equal(isInstrumentalTrack({ songData: { title: '静谧森林' }, lyrics: noticeLyrics }).isInstrumental, true);

    const creditOnly = [
        { start: 0, text: '作曲：久石让' },
        { start: 3000, text: '编曲：久石让' },
        { start: 6000, text: '演奏：东京交响乐团' },
    ];
    assert.equal(isInstrumentalTrack({ songData: { title: 'Summer' }, lyrics: creditOnly }).isInstrumental, true);
    assert.equal(inspectLyricsContent(creditOnly).effectiveLineCount, 0);
});

test('isInstrumentalTrack does NOT false-positive real vocal tracks (Chinese, English, Russian)', () => {
    const cnLyrics = [
        { start: 10000, text: '风那么冷 吹得我的心好疼' },
        { start: 15000, text: '雪花纷飞 飘到眼里成了眼泪' },
        { start: 20000, text: '心那么空 这个冬天没能相拥' },
        { start: 25000, text: '你的身影 我从黑夜盼到天明' },
    ];
    assert.equal(isInstrumentalTrack({ songData: { title: '风那么冷' }, lyrics: cnLyrics }).isInstrumental, false);

    const ruLyrics = [
        { start: 8000, text: 'Привет мой друг на краю земли' },
        { start: 14000, text: 'Когда погаснут все фонари' },
        { start: 20000, text: 'Мы будем петь до самого утра' },
        { start: 26000, text: 'И ветер унесёт вчера' },
    ];
    assert.equal(isInstrumentalTrack({ songData: { title: 'Северный ветер' }, lyrics: ruLyrics }).isInstrumental, false);
});

/* ==================== 2. 频谱-节奏联动情感词 ==================== */

test('modulateEmotionWordsWithSpectrum blocks instrumental tracks and prioritizes high-energy rhythmic chorus lines', () => {
    const lyrics = [
        { start: 10000, end: 14000, original: '夜色静静坠落 孤单的风吹过' },
        { start: 15000, end: 19000, original: '我在低声细语 孤单让人沉默' },
        { start: 52000, end: 56000, original: '孤单的火焰在黑夜里彻底燃烧' },
        { start: 57000, end: 61000, original: '迎着风暴奔跑 向着星光怒吼' },
    ];

    /* 合成 0.5s 频谱：前 30s 静谧低能量，50~65s 高能量+强人声+强鼓点通量 */
    const spectralProfile = [];
    for (let t = 0; t <= 80; t += 0.5) {
        const isChorus = t >= 50 && t <= 64;
        spectralProfile.push({
            time: t,
            energy: isChorus ? 0.92 : 0.16,
            vocalEnergy: isChorus ? 0.9 : 0.18,
            flux: isChorus ? 0.86 : 0.1,
            brightness: isChorus ? 0.78 : 0.22,
        });
    }
    const chorusSegments = [{ start: 50, end: 64, energy: 0.94 }];
    const rhythm = { bpm: 120, confidence: 0.85, beatOffsetSec: 0 };

    const profiles = computeLineAcousticProfile(lyrics, spectralProfile, chorusSegments, rhythm);
    assert.equal(profiles.length, 4);
    assert.ok(profiles[2].intensity > profiles[0].intensity + 0.35, '高潮行声学强度应显著高于平淡主歌行');
    assert.equal(profiles[2].inChorus, true);
    assert.equal(profiles[0].inChorus, false);

    const modulated = modulateEmotionWordsWithSpectrum(
        [
            { word: '孤单', color: '#8FA8B8', emotion: '孤独' },
            { word: '燃烧', color: '#C98A7D', emotion: '热烈' },
            { word: '不存在的幻觉词', color: '#9AB88F', emotion: '虚构' },
        ],
        lyrics,
        spectralProfile,
        chorusSegments,
        rhythm,
        { title: '黑夜燃烧' },
    );

    assert.equal(modulated.some((w) => w.word === '不存在的幻觉词'), false, '应剔除未在歌词中出现的幻觉词');
    const lonely = modulated.find((w) => w.word === '孤单');
    assert.ok(lonely, '应保留真实情感词');
    assert.ok(Array.isArray(lonely.lines) && lonely.lines.includes(2), '「孤单」应锁定到高潮爆发第 2 行');
    assert.equal(lonely.lines.includes(0), false, '应过滤低能量平淡第 0 行上的重复铺色');
    assert.ok(lonely.glowScale > 1.0, `高能量爆发词应获得更高光晕缩放，实际 ${lonely.glowScale}`);

    /* 纯音乐强制返回空 */
    const instRes = modulateEmotionWordsWithSpectrum(
        [{ word: '燃烧', color: '#C98A7D' }],
        lyrics,
        spectralProfile,
        chorusSegments,
        rhythm,
        { title: '黑夜燃烧 (伴奏)' },
    );
    assert.deepEqual(instRes, [], '纯音乐/伴奏情感词必须强制为空');
});

/* ==================== 3. 酷狗高潮 + FFT 频谱边界精校 & 防碎片 ==================== */

test('compactChorusSegments merges nearby fragments and eliminates choppy 3-fragment choruses', () => {
    const choppy = [
        { start: 48, end: 57, energy: 0.88, confidence: 0.9, source: 'acoustic' },
        { start: 61, end: 73, energy: 0.92, confidence: 0.91, source: 'acoustic' }, // gap=4s → 应与上段合并为 48-73
        { start: 96, end: 103, energy: 0.72, confidence: 0.75, source: 'acoustic' }, // 仅 7s 短碎片 → 应剔除
        { start: 132, end: 162, energy: 0.95, confidence: 0.93, source: 'acoustic' },
    ];
    const compacted = compactChorusSegments(choppy, 220);
    assert.equal(compacted.length, 2, `应合并并去碎为 2 段完整高潮，实际 ${compacted.length}`);
    assert.equal(compacted[0].start, 48);
    assert.equal(compacted[0].end, 73);
    assert.equal(compacted[1].start, 132);
    assert.equal(compacted[1].end, 162);
});

test('KuGou /song/climax fused with FFT spectralProfile refines onset/release precisely', () => {
    const kugouSegs = parseKugouClimax({
        status: 1,
        data: [{ start_time: '52000', timelength: '28000' }], // 52s - 80s
    }, 220);
    assert.equal(kugouSegs.length, 1);

    /* 真实 FFT 频谱显示高潮实际在 50.0s 起爆、82.0s 结束 */
    const spectralProfile = [];
    for (let t = 0; t <= 120; t += 0.5) {
        const hot = t >= 50.0 && t <= 82.0;
        spectralProfile.push({
            time: t,
            energy: hot ? 0.92 : 0.22,
            vocalEnergy: hot ? 0.94 : 0.2,
            flux: (Math.abs(t - 50.0) <= 0.5) ? 0.98 : (hot ? 0.72 : 0.15),
            brightness: hot ? 0.75 : 0.3,
        });
    }

    const refined = refineChorusWithSpectrum(kugouSegs, spectralProfile, 220);
    assert.equal(refined.length, 1);
    assert.ok(Math.abs(refined[0].start - 50.0) <= 1.0, `FFT 精校起点应靠近 50.0s，实际 ${refined[0].start}`);
    assert.ok(Math.abs(refined[0].end - 82.0) <= 1.5, `FFT 精校终点应靠近 82.0s，实际 ${refined[0].end}`);
    assert.ok(refined[0].reason.includes('FFT'), '精校结果应标注 FFT');

    const fused = fuseChorusSources({
        selfhostSegments: kugouSegs,
        spectralProfile,
        durationSec: 220,
    });
    assert.equal(fused.source, 'selfhost-kugou');
    assert.equal(fused.segments.length, 1);
    assert.ok(Math.abs(fused.segments[0].start - 50.0) <= 1.0);
});

test('buildSpectralProfile outputs normalized 0.5s FFT buckets from STFT frames', () => {
    const frames = [];
    for (let f = 0; f < 200; f++) {
        const bands = new Float32Array(16);
        const loud = f >= 100;
        for (let b = 0; b < 16; b++) {
            bands[b] = loud ? (b >= 1 && b <= 6 ? 12 : 4) : 1;
        }
        frames.push({ bands, energy: loud ? 120 : 16 });
    }
    const profile = buildSpectralProfile(frames, 512, 16000, 6.4);
    assert.ok(profile.length >= 6);
    const early = profile[1];
    const late = profile[profile.length - 2];
    assert.ok(late.vocalEnergy > early.vocalEnergy + 0.5);
    assert.ok(early.energy >= 0 && early.energy <= 1);
    assert.ok(late.energy >= 0 && late.energy <= 1);
});

/* ==================== 4. 俄语及多语种逐字空格分词 ==================== */

test('parseNeteaseYrc preserves spaces between Cyrillic (Russian), Arabic, and accented Latin words', () => {
    const ruYrc = '[0,4000](0,1200,0)Привет(1300,1200,0)мир(2600,1200,0)любви';
    const parsedRu = parseNeteaseYrc(ruYrc);
    assert.equal(parsedRu.length, 1);
    assert.equal(parsedRu[0].original, 'Привет мир любви');

    const frYrc = '[0,3000](0,1000,0)Été(1100,1000,0)doux';
    const parsedFr = parseNeteaseYrc(frYrc);
    assert.equal(parsedFr[0].original, 'Été doux');

    const arYrc = '[0,3000](0,1000,0)مرحبا(1100,1000,0)بالعالم';
    const parsedAr = parseNeteaseYrc(arYrc);
    assert.equal(parsedAr[0].original, 'مرحبا بالعالم');
});

test('desktop lyrics.html uses Unicode script-aware spacing for Russian & multilingual scripts', () => {
    const html = fs.readFileSync(path.join(REPO, 'web/lyrics.html'), 'utf8');
    assert.ok(html.includes('NO_SPACE_SCRIPT_RE'), 'lyrics.html 应包含不插空格语种正则');
    assert.ok(html.includes('SPACED_SCRIPT_RE'), 'lyrics.html 应包含空格分词多语种正则');
    assert.ok(html.includes('\\p{Script=Cyrillic}'), 'lyrics.html 空格分词应覆盖俄语/西里尔字符区间');
    assert.ok(html.includes('margin-inline-end'), 'lyrics.html 应使用逻辑外边距以兼容 RTL 阿拉伯/希伯来语');
});
