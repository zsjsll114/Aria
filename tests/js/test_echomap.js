/* Echo Map: chronological jumps must never resolve by first matching text. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildEchoRoute, cueAt, seekSeconds, surveyPlaces, timedWords, wordInkAt } from '../../web/src/core/visualizers/echoRoute.js';
import { VisualizerManager } from '../../web/src/core/visualizers/VisualizerManager.js';
import { collectSchemaModeVars } from '../../web/src/config/appearanceSchema.js';
import { DEFAULT_SETTINGS } from '../../web/src/config/defaults.js';
import { MODE_FIELDS_BY_MODE, VIEW_MODES } from '../../web/src/core/vfxRecipe.js';
import { FULL_BLEED_MODES } from '../../web/src/core/lyricPoster.js';
import { fitEchoCamera, planEchoTrail } from '../../web/src/core/visualizers/echoChart.js';
import { papers } from '../../web/src/core/visualizers/echoPlate.js';

const rows = (texts, stamps) => texts.map((original, n) => ({ original, start: stamps?.[n] ?? n * 3900 }));
const returning = () => rows(
  ['作词:匿名', '脚步已越过山脊', '我走向岸边', '你还在流浪吗', '雨落下', '我走向岸边', '你还在流浪吗', '终点站'],
  [0, 3000, 12000, 17000, 48000, 64000, 69000, 80000]
);

test('Echo Map: picker, lazy loader, settings, recipe and full-bleed poster agree', async () => {
  const html = readFileSync(new URL('../../web/index.html', import.meta.url), 'utf8');
  assert.match(html, /class="view-mode-card" data-mode="echomap"/);
  assert.match(html, /src\/styles\/echomap\.css/);
  const cls = await new VisualizerManager().preload('echomap');
  assert.equal(cls.prototype.getModeId(), 'echomap');
  assert.ok(FULL_BLEED_MODES.has('echomap'));
  assert.ok(VIEW_MODES.includes('echomap'));
  const fields = collectSchemaModeVars('echomap');
  assert.deepEqual(fields.slice().sort(), Object.keys(DEFAULT_SETTINGS.modeSettings.echomap).sort());
  assert.ok(fields.every(key => MODE_FIELDS_BY_MODE.echomap.includes(key)));
});

test('Echo Map: landmark at 12s and 64s seeks to 11.8s and 63.8s, keeping source rows', () => {
  const input = returning().map(r => Object.freeze(r));
  const { cues, places, visits } = buildEchoRoute(Object.freeze(input));
  const home = places.find(p => p.visits.length > 1);
  const stops = home.visits.map(i => visits[i]);
  assert.deepEqual(stops.map(v => v.place), [home.id, home.id]);
  assert.deepEqual(stops.map(v => v.pass), [0, 1]);
  assert.deepEqual(stops.map(v => cues[v.first].source), [2, 5]);
  assert.deepEqual(stops.map(v => seekSeconds(cues[v.first], 200)), [11.8, 63.8]);
  assert.deepEqual(stops.map(v => seekSeconds(cues[v.first + 1], 200)), [16.8, 68.8]);
  assert.deepEqual(stops.map(v => cueAt(cues, (seekSeconds(cues[v.first], 200) + .2) * 1000)), [1, 4]);
});

test('Echo Map: detached / read-only / stale / suspended seek events never touch the deck', async t => {
  const cls = await new VisualizerManager().preload('echomap');
  const fx = new cls(null);
  const input = returning();
  const route = buildEchoRoute(input);
  const writes = [];
  const globals = {
    playbackGeneration: 4, lyricOffset: 200, lyrics: input, mainVisManager: { activeInstance: fx, lines: input },
    Aria: { __npActive: () => false }, audio: { duration: 100, set currentTime(v) { writes.push(v); } },
  };
  for (const [key, val] of Object.entries(globals)) {
    const prior = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => {
      if (prior) Object.defineProperty(globalThis, key, prior);
      else delete globalThis[key];
    });
    globalThis[key] = val;
  }
  Object.assign(fx, { route, lines: input, liveLines: input, generation: 4, live: true, isRunning: true });
  fx._seek(route, route.cues[1]);
  fx._seek(route, route.cues[4]);
  assert.deepEqual(writes, [11.8, 63.8]);
  assert.equal(fx.ms, 64000);
  fx._seek(buildEchoRoute(input), route.cues[1]);
  globalThis.Aria.__npActive = () => true;
  fx._seek(route, route.cues[1]);
  globalThis.Aria.__npActive = () => false;
  fx.isRunning = false;
  fx._seek(route, route.cues[1]);
  fx.isRunning = true;
  globalThis.playbackGeneration++;
  fx._seek(route, route.cues[1]);
  globalThis.playbackGeneration--;
  globalThis.lyrics = input.slice();
  fx._seek(route, route.cues[1]);
  assert.deepEqual(writes, [11.8, 63.8]);
});

test('Echo Map: times sort without mutating lyrics, zero and floating point boundaries are exact', () => {
  const { cues } = buildEchoRoute([
    { original: '落日', start: '50700' }, { text: '晨曦', time: 0 },
    { original: '无时间' }, { original: '错误', start: null }, null, { words: {}, start: 1 },
  ]);
  assert.deepEqual(cues.map(c => c.source), [1, 0]);
  assert.equal(cueAt(cues, -1), -1);
  assert.equal(cueAt(cues, 0), 0);
  assert.equal(cueAt(cues, 50699.999), 0);
  assert.equal(cueAt(cues, (50.05 + .65) * 1000), 1);
  assert.equal(seekSeconds(cues[0], 900), 0);
  assert.equal(seekSeconds(cues[1], -300), 51);
  assert.equal(seekSeconds(cues[1], -300, 35), 35);
});

test('Echo Map: punctuation and fullwidth variants revisit one place three times', () => {
  const { places, visits } = buildEchoRoute(rows([
    'Ａ Blue Dawn', 'Over the bay', 'Break one', 'A blue dawn!', 'Over the bay…',
    'Break two', 'A blue dawn', 'OVER THE BAY.',
  ]));
  assert.deepEqual(places.filter(p => p.visits.length > 1).map(p => p.visits.map(i => visits[i].first)), [[0, 3, 6]]);
});

test('Echo Map: no landfall inferred from a single hook, fillers or duration-only chorus estimates', () => {
  for (const text of [
    ['走向远方', '啊啊', '走向远方', '啊啊'],
    ['Oh', 'La la', 'Oh', 'La la'],
    ['一样的词', '一样的词', '一样的词', '一样的词'],
    ['橱窗玻璃', '田野', '橱窗玻璃', '海港'],
    ['树影', '小径', '车站', '日暮', '入夜'],
  ]) {
    const route = buildEchoRoute(rows(text), { duration: 100, chorusSegments: [{ start: 1, end: 8 }] });
    assert.ok(route.places.every(p => p.visits.length === 1));
    assert.ok(route.places.every(p => text.includes(p.title)));
    assert.equal(route.cues.length, text.length);
  }
});

test('Echo Map: pending, explicit instrumental and a single real lyric are different', () => {
  assert.equal(buildEchoRoute([]).type, 'pending');
  assert.equal(buildEchoRoute(rows(['暂无歌词', '作词：无名', '[Chorus]', '歌词加载中…'])).type, 'pending');
  assert.equal(buildEchoRoute(rows(['[Instrumental]'])).type, 'instrumental');
  assert.equal(buildEchoRoute(rows(['纯音乐，请欣赏'])).type, 'instrumental');
  const absent = buildEchoRoute(returning(), { title: '银海 (Instrumental)' });
  assert.equal(absent.type, 'instrumental');
  assert.deepEqual([absent.cues, absent.places, absent.visits], [[], [], []]);
  const single = buildEchoRoute(rows(['[Intro]', '我'], [0, 5000]));
  assert.equal(single.type, 'lyrics');
  assert.equal(cueAt(single.cues, 4999), -1);
  assert.equal(cueAt(single.cues, 5000), 0);
});

test('Echo Map: shape real word timings without losing punctuation or accepting fabricated timing', () => {
  const words = [{ text: 'North', start: 0, end: 630 }, { text: 'bound', start: 650, duration: 800 }];
  assert.deepEqual(timedWords({ words }, 'North,  bound!').map(w => [w.index, w.start, w.end]), [[0, 0, 630], [8, 650, 1450]]);
  assert.deepEqual(timedWords({ words }, 'North, still bound'), []);
  assert.deepEqual(timedWords({ words, wordTiming: 'synthesized' }, 'North bound'), []);
  assert.deepEqual(timedWords({ words: [null] }, 'North'), []);
  for (const text of ['أصوات المساء', '歌声👩‍🎤']) {
    assert.deepEqual(timedWords({ words: [{ text, start: 0, end: 1500 }] }, text), []);
  }
  assert.deepEqual(timedWords({ words: [{ text: 'cafe', start: 0, end: 630 }] }, 'cafe\u0301'), []);
  assert.deepEqual(timedWords({ words: [{ text: '青', start: 0, end: 320 }] }, '青\u{E0100}'), []);
});

test('Echo Map: current word progresses between supplied boundaries and clears on backward seeks', () => {
  const words = timedWords({
    words: [{ text: 'Ocean', start: 12000, end: 12800 }, { text: 'light', start: 13500, end: 15100 }],
  }, 'Ocean… light');
  const ink = (s, reduced = false) => words.map(word => wordInkAt(word, (s + .2) * 1000, reduced));
  assert.deepEqual(ink(11.79), [-1, -1]);
  assert.deepEqual(ink(11.8), [0, -1]);
  assert.deepEqual(ink(12.2), [50, -1]);
  assert.deepEqual(ink(12.5999), [99.5, -1]);
  assert.deepEqual(ink(12.6), [100, -1]);
  assert.deepEqual(ink(12.9), [100, -1]); // actual gap, not guessed text motion
  assert.deepEqual(ink(14.1), [100, 50]);
  assert.deepEqual(ink(14.1, true), [100, 0]); // discrete focus for reduced motion
  assert.deepEqual(ink(11.9), [12.5, -1]); // backward seek restores prior states
  assert.deepEqual(ink(14.9), [100, 100]);
});

test('Echo Map: gradient follows the clock without repainting other words or leaving stale fills', async () => {
  const cls = await new VisualizerManager().preload('echomap');
  const fx = new cls(null);
  const changes = [];
  fx.reduced = { matches: false };
  fx.ink = [1000, 2200].map(start => {
    const style = {
      setProperty(key, value) { changes.push([start, key, value]); },
      removeProperty(key) { changes.push([start, key, null]); },
    };
    return { node: { dataset: {}, style }, start, end: start + 1000 };
  });
  function sample(ms) {
    fx.ms = ms;
    fx._sing();
    return fx.ink.map(word => word.node.dataset.wordInk);
  }
  assert.deepEqual(sample(999), ['waiting', 'waiting']);
  changes.length = 0;
  for (const ms of [1000, 1250, 1250, 1254, 1255, 1750]) {
    assert.deepEqual(sample(ms), ['current', 'waiting']);
  }
  assert.deepEqual(changes, ['0%', '25%', '25.5%', '75%'].map(p => [1000, '--echo-flow', p]));
  assert.deepEqual(sample(2100), ['sung', 'waiting']);
  assert.deepEqual(changes.at(-1), [1000, '--echo-flow', null]);
  assert.deepEqual(sample(2700), ['sung', 'current']);
  assert.deepEqual(changes.at(-1), [2200, '--echo-flow', '50%']);
  assert.deepEqual(sample(1500), ['current', 'waiting']);
  assert.deepEqual(changes.slice(-2), [[1000, '--echo-flow', '50%'], [2200, '--echo-flow', null]]);
  fx.reduced.matches = true;
  changes.length = 0;
  sample(1500);
  sample(1650);
  sample(1900);
  assert.deepEqual(changes, [[1000, '--echo-flow', '0%']]);
});

test('Echo Map: caption, translation and all phases of sung ink remain readable on every paper', () => {
  const rgb = color => Array.from(color.match(/[0-9a-f]{2}/gi), x => parseInt(x, 16) / 255);
  const luma = channels => channels.reduce((sum, v, i) =>
    sum + [.2126, .7152, .0722][i] * (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), 0);
  const ratio = (a, b) => (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
  for (const paper of Object.values(papers)) {
    const bg = rgb(paper.paper);
    for (const color of [paper.ink, paper.quiet, paper.sung, paper.accent, paper.waiting]) {
      assert.ok(ratio(luma(rgb(color)), luma(bg)) >= 4.5, color + ' on ' + paper.paper);
    }
    const peak = rgb(paper.accent);
    for (const edge of [rgb(paper.sung), rgb(paper.waiting)]) {
      for (let step = 1; step < 20; step++) {
        const blend = peak.map((c, i) => c + (edge[i] - c) * step / 20);
        assert.ok(ratio(luma(blend), luma(bg)) >= 4.5, 'gradient on ' + paper.paper);
      }
    }
  }
});

test('Echo Map: deterministic survey fits the screen and flips axes on tall maps', () => {
  const route = buildEchoRoute(returning());
  const points = surveyPlaces(24, route.seed, 2);
  assert.deepEqual(points, surveyPlaces(24, buildEchoRoute(returning()).seed, 2));
  assert.deepEqual(points.map(({ x, y }) => ({ x: y, y: x })), surveyPlaces(24, route.seed, .5));
  assert.ok(points.every(({ x, y }) => x > 0 && x < 1 && y > 0 && y < 1));
  assert.deepEqual(surveyPlaces(1, route.seed, .4), [{ x: .5, y: .5 }]);
});

test('Echo Map: cap the whole curved trail in narrow and wide frames, even while following a far stop', () => {
  const route = { cues: [{}], visits: [0,0,1,2,0].map(place => ({ place })) };
  for (const box of [{x: 12, y: 44, w: 230, h: 65}, {x: 54, y: 68, w: 920, h: 365}]) {
    const points = [{x: box.x + 18, y: box.y + 18},
      {x: box.x + box.w - 18, y: box.y + box.h - 18},
      {x: box.x + box.w - 19, y: box.y + 18}];
    const { curves, bounds } = planEchoTrail(route, points, box.w < 240);
    assert.equal(curves.length, 4);
    assert.ok(bounds.t < box.y - 15, 'the old top clip cuts a returning loop');
    const overview = fitEchoCamera(bounds, box, null, 1);
    const a = fitEchoCamera(bounds, box, points[0], 1.72);
    const b = fitEchoCamera(bounds, box, points[1], 1.72);
    for (const camera of [overview, a, b, {
      zoom: (a.zoom + b.zoom) / 2, dx: (a.dx + b.dx) / 2, dy: (a.dy + b.dy) / 2,
    }]) {
      for (const curve of curves) for (let step = 0; step <= 100; step++) {
        const t = step / 100, q = 1 - t;
        const value = axis => q**3 * curve[0][axis] + 3*q*q*t * curve[1][axis] +
          3*q*t*t * curve[2][axis] + t**3 * curve[3][axis];
        const x = camera.dx + camera.zoom * value('x');
        const y = camera.dy + camera.zoom * value('y');
        assert.ok(x >= box.x + 9 && x <= box.x + box.w - 9);
        assert.ok(y >= box.y + 9 && y <= box.y + box.h - 9);
      }
    }
  }
});

test('Echo Map: a compact route can still zoom, and a point needs no squashing', () => {
  const box = { x: 0, y: 0, w: 300, h: 220 };
  const points = [{ x: 100, y: 100 }, { x: 170, y: 110 }];
  const route = { cues: [], visits: [] };
  const { bounds, curves } = planEchoTrail(route, points, false);
  assert.equal(curves.length, 1);
  assert.equal(fitEchoCamera(bounds, box, points[0], 1.72).zoom, 1.72);
  const one = planEchoTrail(route, points.slice(0, 1), false);
  assert.equal(one.curves.length, 0);
  assert.deepEqual(fitEchoCamera(one.bounds, box, null, 1), {zoom:1, dx:0, dy:0});
});
