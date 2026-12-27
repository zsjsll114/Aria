/* 逐字升级和离线对齐都不能接管原文或曲目时钟。全部使用合成数据。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getLyricOffset, initLyricOffsetControl, setLyricOffset } from '../../web/src/app/40-playback-state.js';
import { alignWordCandidate, graftWordTiming } from '../../web/src/parsers/lyricMatch.js';
import { parseLrc } from '../../web/src/parsers/lrcParser.js';
import { ensureWordTiming, realWordsOf } from '../../web/src/parsers/wordTiming.js';
import { applyAlignment, lyricSignature, needsAlign } from '../../web/src/services/wordAlign.js';

const reference = [...'甲乙丙丁甲乙丙丁'].map((ch, i) => ({
    start: i * 4000 + 2000, end: i * 4000 + 6000, original: ch + '，燈火。', translation: 'glow ' + i,
}));
function candidate(shift, lines = reference) {
    return lines.map((line, i) => {
        const start = line.start + shift(i);
        const original = line.original[0] + '灯火';
        const words = [...original].map((text, j) => ({ text, start: start + j * 400, end: start + j * 400 + 350 }));
        return { original, start, end: start + 1200, words };
    });
}

test('没有唯一锚点的重复副歌：同字渐漂、错曲或坏词元都不能通过', () => {
    assert.equal(graftWordTiming(reference, candidate(i => i * 500), 'tencent'), null);
    const wrong = candidate(() => 0);
    for (const l of wrong) l.words[0].text = '错';
    assert.equal(graftWordTiming(reference, wrong, 'tencent'), null);
    const badTimes = candidate(() => 0);
    for (const l of badTimes) l.words[1].start = l.start - 400;
    assert.equal(graftWordTiming(reference, badTimes, 'tencent'), null);
});

test('可信的逐字只补节拍：繁简、标点、翻译、行起止和输入数据保持原样', () => {
    const upgraded = graftWordTiming(reference, candidate(() => 80), 'tencent');
    assert.ok(upgraded);
    for (const [i, row] of upgraded.entries()) {
        assert.equal(row.start, reference[i].start);
        assert.equal(row.end, reference[i].end);
        assert.equal(row.translation, reference[i].translation);
        assert.equal(row.words.map(w => w.text).join(''), reference[i].original);
        assert.equal(realWordsOf(row)[0].start, row.start + 80);
        assert.equal(reference[i].words, undefined);
    }
    const shifted = [...'甲乙丙丁戊己庚辛'].map((ch, i) => ({ ...reference[i], original: ch + '灯火' }));
    const aligned = alignWordCandidate(shifted, { originals: candidate(() => -1500, shifted) });
    assert.deepEqual(graftWordTiming(shifted, aligned.originals, 'tencent').map(l => l.start), shifted.map(l => l.start));
});

test('离线的行文、实际词元都要匹配，不能覆盖真逐字，也不能冒充平台时间', () => {
    const offline = candidate(() => 100).map((row, i) => ({ ...row, text: reference[i].original }));
    const base = ensureWordTiming(reference);
    base[1] = graftWordTiming(reference, candidate(() => 50), 'tencent')[1];
    const out = graftWordTiming(base, offline, 'offline');
    assert.equal(out[1], base[1]);
    assert.equal(out[0].start, base[0].start);
    assert.equal(out[0].words[0].start, base[0].start + 100);
    assert.equal(realWordsOf(out[0]), null);
    assert.equal(ensureWordTiming(out), out);
    assert.equal(needsAlign(out), false);
    const fake = base.map(() => [{ text: '错歌', start: 0, end: 1000 }]);
    assert.deepEqual(applyAlignment(out, fake), out);
    assert.equal(graftWordTiming(base, offline.slice(1), 'offline'), null);
    const drift = candidate(i => i * 500).map((row, i) => ({ ...row, text: reference[i].original }));
    assert.equal(graftWordTiming(base, drift, 'offline'), null);
    const partial = offline.map((row, i) => ({ ...row, confidence: i === 2 ? 0.1 : 0.9 }));
    assert.equal(graftWordTiming(base, partial, 'offline')[2], base[2]);
    assert.equal(graftWordTiming(base, offline.map(r => ({ ...r, text: '错误' })), 'offline'), null);
    assert.equal(graftWordTiming(base, offline.map((r, i) => ({ ...r, words: fake[i] })), 'offline'), null);
});

test('频谱对齐缓存也不能覆盖原词、倒排时间或把不同长度的行混为一条', () => {
    const flat = ensureWordTiming(reference);
    const changed = flat.map(line => ({ ...line, end: line.end - 300 }));
    assert.notEqual(lyricSignature(flat), lyricSignature(changed));
    const fake = flat.map(line => line.words.map(w => ({...w})));
    fake[0][0].text = '错';
    fake[1][1].start = flat[1].start;
    fake[2].at(-1).end += 300;
    fake[3][0].start = NaN;
    const checked = applyAlignment(flat, fake);
    for (let i = 0; i < 4; ++i) assert.equal(checked[i], flat[i]);
    assert.notEqual(checked[4], flat[4]);
});

test('箭头、滚轮与输入均正提前负延迟，已有逐曲偏移和 LRC offset 分开使用', () => {
    const up = new EventTarget(), down = new EventTarget(), input = new EventTarget();
    const els = { lyricOffsetUp: up, lyricOffsetDown: down, lyricOffsetInput: input };
    let storage = JSON.stringify({ 'netease:1': -300, 'tencent:1': 400 });
    const initial = storage;
    const attrs = {
        currentSongKey: 'netease:1', lyricOffset: 0, lyrics: [],
        document: { getElementById: id => els[id] },
        localStorage: { getItem: () => storage, setItem: (_, value) => { storage = value; } },
    };
    const restore = Object.keys(attrs).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
    try {
        Object.assign(globalThis, attrs);
        initLyricOffsetControl();
        assert.equal(getLyricOffset('netease:1'), -300);
        assert.equal(storage, initial);
        const at = parseLrc('[offset:400]\n[00:05.400]甲')[0].time;
        const cue = () => at - globalThis.lyricOffset;
        const wheel = dy => input.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: dy }));
        up.dispatchEvent(new Event('click'));
        assert.equal(cue(), 4900);
        assert.equal(input.value, '0.1');
        down.dispatchEvent(new Event('click'));
        assert.equal(cue(), 5000);
        wheel(1);
        assert.equal(cue(), 5100);
        wheel(0);
        assert.equal(cue(), 5100);
        wheel(-1);
        assert.equal(cue(), 5000);
        input.value = '0.2';
        input.dispatchEvent(new Event('change'));
        assert.equal(cue(), 4800);
        assert.equal(getLyricOffset('netease:1'), 200);
        setLyricOffset(0);
        assert.equal(getLyricOffset('tencent:1'), 400);
    } finally {
        for (const [key, desc] of restore) {
            if (desc) Object.defineProperty(globalThis, key, desc);
            else delete globalThis[key];
        }
    }
});
