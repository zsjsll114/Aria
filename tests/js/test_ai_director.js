/* ============================================================
 * tests/js/test_ai_director.js — AI 全域歌词导演核心与契约单测
 * ============================================================ */
import test from 'node:test';
import assert from 'node:assert/strict';

import { APPEARANCE_MODES } from '../../web/src/config/appearanceSchema.js';
import { buildSongContext, songKeyOf } from '../../web/src/core/director/songContext.js';
import { PROFILES } from '../../web/src/core/director/profiles.js';
import { getModeParamSpecs, sanitizeBeatEffects, sanitizeParams } from '../../web/src/core/director/params.js';
import { createModeCatalog, normalizeProfile, rankModes } from '../../web/src/core/director/ranker.js';
import { addFeedback, briefPrint, emptyTaste, similarity, tasteBias, tasteSummary } from '../../web/src/core/director/taste.js';
import { MAX_SONGS, createDirectorStore } from '../../web/src/core/director/store.js';
import { callDirectorJson, endpointUrl, extractJson, thinkingFieldsFor } from '../../web/src/core/director/llmClient.js';
import { createDirectorEngine, isSafeMoment } from '../../web/src/core/director/directorEngine.js';

function makeMemStorage() {
    const map = new Map();
    return {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => { map.set(k, String(v)); },
    };
}

test('profiles cover all 23 built-in Aria modes and every knob matches appearanceSchema', () => {
    assert.equal(APPEARANCE_MODES.length, 23);
    for (const m of APPEARANCE_MODES) {
        const prof = PROFILES[m.id];
        assert.ok(prof, `missing director profile for mode ${m.id}`);
        assert.ok(prof.host && prof.axes, `profile ${m.id} must have host and axes`);
        const specs = getModeParamSpecs(m.id);
        for (const knobKey of Object.keys(prof.knobs || {})) {
            assert.ok(specs[knobKey], `knob ${m.id}.${knobKey} not found in APPEARANCE_SECTIONS.core`);
        }
    }
    const sumi = sanitizeParams('sumi', {
        sumiPalette: 'moonink',
        sumiBleed: 99, // clamp to 1.4
        highlightColor: '#ff0000', // skipped on purpose
        unknownField: 'evil',
    });
    assert.equal(sumi.sumiPalette, 'moonink');
    assert.equal(sumi.sumiBleed, 1.4);
    assert.equal('highlightColor' in sumi, false);
    assert.equal('unknownField' in sumi, false);

    assert.deepEqual(sanitizeBeatEffects({ on: true, strength: 1.5 }), {
        bgAudioPulse: true,
        bgAudioPulseStrength: 90,
    });
});

test('songContext cleans credits, detects repeated chorus runs, and folds long songs', () => {
    const lines = [
        { time: 0, end: 2, text: '作词：张三' },
        { time: 2, end: 4, text: 'TME 版权所有' },
        { time: 5, end: 8, text: '雨夜走过空荡的街灯' },
        { time: 9, end: 12, text: '风吹起你留下的信' },
        { time: 13, end: 16, text: '雨夜走过空荡的街灯' },
        { time: 17, end: 20, text: '风吹起你留下的信' },
    ];
    const ctx = buildSongContext({
        song: { id: '42', source: 'qq', title: '雨夜', artist: '林间' },
        lines,
        durationSeconds: 180,
    });
    assert.equal(songKeyOf({ id: '42', source: 'qq' }), 'qq:42');
    assert.equal(ctx.structure.lines, 4);
    assert.equal(ctx.structure.chorusLines, 4);
    assert.doesNotMatch(ctx.lyrics, /作词|版权所有/);
    assert.match(ctx.lyrics, /C 雨夜走过空荡的街灯/);
});

test('ranker scores imagery/axes/tags and handles unknown mod modes cleanly', () => {
    const store = createDirectorStore(makeMemStorage());
    const catalog = createModeCatalog({
        getModeProfile: (id) => store.getModeProfile(id),
        getModeLabel: (id) => id,
    });
    const brief = {
        summary: '烟雨山水间孤独执笔，东方留白水墨意境',
        tags: ['古风', '抒情', '孤独', '自然'],
        imagery: ['山水', '烟雨', '墨'],
        energy: { overall: 0.3 },
        visual: { motion: 0.35, density: 0.35, warmth: 0.85, space: 0.45, story: 0.8 },
        confidence: 0.9,
    };
    const allIds = [...APPEARANCE_MODES.map((m) => m.id), 'custom-mod-ink'];
    const { ranked } = rankModes(brief, allIds, catalog, {});
    assert.equal(ranked[0].id, 'sumi', `expected sumi top-ranked, got ${ranked[0].id}`);
    assert.equal(catalog.isKnownProfile('custom-mod-ink'), false);

    const prof = normalizeProfile({
        id: 'custom-mod-ink',
        host: '水墨云雾',
        axes: { motion: 0.3, density: 0.3, warmth: 0.9, space: 0.5, story: 0.8 },
        energy: [0.1, 0.5],
        fit: ['古风', '非法标签'],
        avoid: ['电子'],
        keywords: ['山水'],
    });
    assert.deepEqual(prof.fit, ['古风']);
    store.setModeProfile('custom-mod-ink', prof);
    assert.equal(catalog.isKnownProfile('custom-mod-ink'), true);
});

test('taste learning computes similarity bias clamped to [-0.15, 0.12] and summaries', () => {
    const b1 = { summary: '雨夜孤独抒情', tags: ['伤感', '夜晚', '孤独'], visual: { motion: 0.25, density: 0.3, warmth: 0.5, space: 0.4, story: 0.8 }, energy: { overall: 0.25 } };
    const p1 = briefPrint(b1);
    assert.ok(similarity(p1, p1) > 0.99);

    let taste = emptyTaste();
    for (let i = 0; i < 4; i += 1) {
        taste = addFeedback(taste, { k: `s${i}`, t: `歌${i}`, ...p1, kind: 'switch', from: 'tunnel', to: 'mist' });
    }
    const bias = tasteBias(taste, p1);
    assert.equal(bias.mist, 0.12);
    assert.equal(bias.tunnel, -0.15);
    const sum = tasteSummary(taste);
    assert.equal(sum.liked[0].mode, 'mist');
    assert.equal(sum.disliked[0].mode, 'tunnel');
});

test('store enforces 600-song LRU, rejects __proto__, and imports Folia mod-data.json', () => {
    const store = createDirectorStore(makeMemStorage());
    for (let i = 0; i < MAX_SONGS + 5; i += 1) {
        store.setSong(`qq:${i}`, { d: { mode: 'cover', at: i } });
    }
    assert.equal(store.songCount(), MAX_SONGS);
    assert.equal(store.getSong('qq:0'), null);
    assert.ok(store.getSong(`qq:${MAX_SONGS + 4}`));

    const imp = store.importData({
        '__proto__': { polluted: true },
        'song:netease:99': { b: { summary: '测试' }, d: { mode: 'mist', params: {}, reason: '雾窗', at: 1 } },
        'decisions:online:qq:88': { mode: 'sumi', params: {}, reason: '旧版', at: 2 },
        taste: { v: 1, items: [{ k: 'x', kind: 'up', to: 'sumi', v: [0.3, 0.3, 0.8, 0.4, 0.7], e: 0.3, g: ['古风'] }] },
        modeProfiles: { 'folia-x': { host: '折纸剧场', axes: { motion: 0.4, density: 0.4, warmth: 0.8, space: 0.5, story: 0.7 }, energy: [0.2, 0.7], fit: [], avoid: [], keywords: [] } },
    });
    assert.equal(imp.ok, true);
    assert.equal(imp.songs, 2);
    assert.equal(imp.legacy, 1);
    assert.equal(imp.profiles, 1);
    assert.equal(({}).polluted, undefined);
    assert.equal(store.getSong('qq:88').d.mode, 'sumi');
    assert.equal(store.getSong('netease:99').d.mode, 'mist');
});

test('llmClient handles thinking flags, URL normalization, JSON extraction, and 400 compat fallback', async () => {
    assert.equal(endpointUrl('https://api.deepseek.com', 'chat/completions'), 'https://api.deepseek.com/v1/chat/completions');
    assert.equal(endpointUrl('https://open.bigmodel.cn/api/paas/v4/', 'chat/completions'), 'https://open.bigmodel.cn/api/paas/v4/chat/completions');
    assert.deepEqual(thinkingFieldsFor({ method: 'auto', provider: 'deepseek' }), { thinking: { type: 'disabled' } });
    assert.deepEqual(extractJson('<think>hmm</think>\n```json\n{"mode":"sumi"}\n```'), { mode: 'sumi' });

    const seenBodies = [];
    const fakeFetch = async (_url, init) => {
        const body = JSON.parse(init.body);
        seenBodies.push(body);
        if ('response_format' in body) {
            return new Response('unsupported field: response_format', { status: 400 });
        }
        return new Response(JSON.stringify({
            choices: [{ message: { content: '{"mode":"mist","reason":"雨夜"}' } }],
            usage: { prompt_tokens: 100, completion_tokens: 20 },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const res = await callDirectorJson({
        endpoint: { format: 'openai', provider: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', apiKey: 'sk-test', local: false, thinkingMethod: 'auto' },
        system: 'sys',
        user: 'usr',
        fetchImpl: fakeFetch,
    });
    assert.equal(seenBodies.length, 2);
    assert.deepEqual(res.json, { mode: 'mist', reason: '雨夜' });
    assert.ok(res.compat.drop.includes('response_format'));
    assert.equal(res.usage.input, 100);
});

test('directorEngine runs full pipeline, waits for lyric gap, caches memory, rerolls, and restores', async () => {
    const lines = [
        { startTime: 2, endTime: 8, fullText: '雨夜站在霓虹尽头' },
        { startTime: 10, endTime: 16, fullText: '窗上雾气写着你的名字' },
    ];
    assert.equal(isSafeMoment(lines, 5), false);
    assert.equal(isSafeMoment(lines, 2.2), true);
    assert.equal(isSafeMoment(lines, 9), true);

    const store = createDirectorStore(makeMemStorage());
    store.setConfig({ enabled: true, autoProfileMods: true, switchInGapOnly: true, autoTune: true, controlPulse: true });

    let pos = 5; // mid-line
    let curMode = 'cover';
    let curParams = {};
    let curPulse = { bgAudioPulse: true, bgAudioPulseStrength: 60 };
    const calls = [];

    const engine = createDirectorEngine({
        store,
        getModes: () => [{ id: 'cover', label: '默认' }, { id: 'mist', label: '雾窗' }, { id: 'sumi', label: '浮墨' }, { id: 'mod-rain', label: '雨幕' }],
        getCurrentSong: () => ({ id: 's1', source: 'qq', title: '雨夜来信', artist: '阿晚' }),
        getCurrentLyrics: () => lines,
        getDuration: () => 180,
        getPosition: () => pos,
        getCurrentMode: () => curMode,
        getCurrentParams: () => curParams,
        getCurrentPulse: () => curPulse,
        applyDecision: ({ mode, params, pulse }) => {
            curMode = mode;
            curParams = params;
            if (pulse) curPulse = pulse;
        },
        callJson: async ({ system, user }) => {
            calls.push(system.slice(0, 10));
            if (system.includes('评论员')) {
                return { json: { modes: [{ id: 'mod-rain', host: '雨幕玻璃', axes: { motion: 0.3, density: 0.3, warmth: 0.4, space: 0.6, story: 0.7 }, energy: [0.1, 0.5], fit: ['夜晚'], avoid: [], keywords: ['雨'] }] }, usage: { input: 30, output: 10 }, ms: 5 };
            }
            if (system.includes('音乐分析师')) {
                return { json: { summary: '雨夜独白的失眠抒情', mood: ['孤独'], tags: ['抒情', '夜晚', '孤独'], arc: '平缓', contrast: '', imagery: ['雨', '雾', '车窗'], energy: { overall: 0.25 }, visual: { motion: 0.25, density: 0.3, warmth: 0.5, space: 0.45, story: 0.75 }, known: false, confidence: 0.9 }, usage: { input: 60, output: 30 }, ms: 8 };
            }
            const pick = user.includes('要避开的模式：mist') ? 'sumi' : 'mist';
            return { json: { mode: pick, params: { fontSize: 1.1 }, pulse: { on: false, strength: 0.4 }, reason: '贴合雨夜氛围', confidence: 0.9 }, usage: { input: 80, output: 20 }, ms: 7 };
        },
    });

    await engine.directCurrentSong({ manual: true });
    assert.equal(engine.getState().phase, 'waiting_gap');
    assert.equal(curMode, 'cover'); // must NOT cut mid-line!
    assert.equal(store.getModeProfile('mod-rain')?.host, '雨幕玻璃');

    // applyNow switches immediately
    assert.equal(engine.applyNow(), true);
    assert.equal(curMode, 'mist');
    assert.equal(curParams.fontSize, 1.1);
    assert.equal(curPulse.bgAudioPulse, false);

    // memory hit skips LLM calls
    const countBefore = calls.length;
    await engine.directCurrentSong({ manual: true, immediate: true });
    assert.equal(calls.length, countBefore);
    assert.equal(engine.getState().plan.fromMemory, true);

    // restore rolls back to original snapshot
    assert.equal(engine.restoreOriginal(), true);
    assert.equal(curMode, 'cover');

    // rate + reroll records taste and avoids mist
    engine.rate('down');
    engine.reroll();
    await new Promise((r) => setTimeout(r, 30));
    pos = 9;
    engine.applyNow();
    assert.equal(curMode, 'sumi');
    engine.dispose();
});
