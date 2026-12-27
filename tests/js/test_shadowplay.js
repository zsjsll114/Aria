import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shadowScore, shadowAt, wordHeat, wordLight } from '../../web/src/core/visualizers/shadowplayScore.js';
import {
  SHADOWPLAY_SCENES,
  SCENE_META,
  getSceneMeta,
  blendScenePalettes,
  rgbCss,
} from '../../web/src/core/visualizers/shadowplay/shadowplayPalettes.js';
import { VisualizerManager } from '../../web/src/core/visualizers/VisualizerManager.js';
import { FULL_BLEED_MODES, TEXT_SAFE_MODES } from '../../web/src/core/lyricPoster.js';
import { APPEARANCE_MODE_MAP, collectSchemaModeVars } from '../../web/src/config/appearanceSchema.js';
import { DEFAULT_SETTINGS } from '../../web/src/config/defaults.js';
import { VIEW_MODES, MODE_FIELDS_BY_MODE } from '../../web/src/core/vfxRecipe.js';

const row = (original, start, end, extra = {}) => ({ original, start, end, ...extra });
const rows = [
  row('风停了', 500, 2900),
  row('把渡口的每一盏灯火都装上小船', 3500, 6300),
  row('一声桨', 7200, 9510),
  row('风停了', 10200, 13200),
];

test('real card, optional registration, appearance, poster and recipe agree', async () => {
  const m = new VisualizerManager();
  assert.equal((await m.preload('shadowplay')).prototype.getModeId(), 'shadowplay');
  assert.ok(
    readFileSync(new URL('../../web/index.html', import.meta.url), 'utf8').includes(
      'class="view-mode-card" data-mode="shadowplay"'
    )
  );
  assert.equal(APPEARANCE_MODE_MAP.shadowplay.label, '走马影 · Shadowplay');
  assert.ok(FULL_BLEED_MODES.has('shadowplay') && TEXT_SAFE_MODES.has('shadowplay') && VIEW_MODES.includes('shadowplay'));
  const fields = Object.keys(DEFAULT_SETTINGS.modeSettings.shadowplay).sort();
  assert.deepEqual(collectSchemaModeVars('shadowplay').sort(), fields);
  assert.deepEqual([...MODE_FIELDS_BY_MODE.shadowplay].sort(), fields);
});

test('three sets reflect observed line length and distant recurrence, never assumed song structure', () => {
  const cues = shadowScore(rows);
  assert.deepEqual(
    cues.map((c) => c.scene),
    ['bough', 'ferry', 'bough', 'wings']
  );
  const fast = shadowScore(
    Array.from({ length: 9 }, (_, i) => row(i % 2 ? '夜' : '夜里的小船悄悄越过山和风', i * 320, i * 320 + 300))
  );
  assert.equal(new Set(fast.map((c) => c.scene)).size, 1);
});

test('silence, metadata, duplicate and bad timestamps, backwards seeks and an open last cue', () => {
  const cues = shadowScore([
    row('作词：甲', 0, 90),
    row('没时间', null, null),
    row('错', 3500, 3800),
    ...rows,
    row('留白', 15000),
  ]);
  assert.equal(shadowAt(cues, 0).cue, null);
  assert.equal(shadowAt(cues, 4000).cue.text, rows[1].original);
  assert.equal(shadowAt(cues, 6500).cue, null);
  assert.equal(shadowAt(cues, 10500).cue.text, '风停了');
  assert.equal(shadowAt(cues, 700).cue.source, 3);
  assert.equal(shadowAt(cues, 99000).cue.text, '留白');
});

test('only matching genuine word spans progress, preserving punctuation and RTL text', () => {
  const words = [
    { text: 'Hello', start: 500, end: 800 },
    { text: '月', start: 900, end: 1350 },
  ];
  const get = (extra) => shadowScore([row('Hello， 月!', 500, 1500, extra)])[0].spans;
  assert.equal(
    get({ words })
      .map((x) => x.text)
      .join(''),
    'Hello， 月!'
  );
  assert.equal(get({ words, wordTiming: 'synthesized' }).length, 0);
  assert.equal(get({ words: [{ ...words[0], text: 'other' }, words[1]] }).length, 0);
  assert.equal(get({ words: [words[0], { ...words[1], end: 1900 }] }).length, 0);
  assert.equal(wordLight(950, 900, 1000), 50);
  assert.equal(wordLight(850, 900, 1000), 0);
  assert.equal(wordLight(2200, 900, 1000), 100);
  assert.equal(shadowScore([row('على ضفة النهر', 0, 5000)])[0].text, 'على ضفة النهر');
});

test('word glow follows the playback clock and releases faster on short syllables', () => {
  assert.equal(wordHeat(949, 950, 1800), 0);
  assert.equal(wordHeat(950, 950, 1800), 1);
  assert.equal(wordHeat(1799, 950, 1800), 1);
  assert.equal(wordHeat(1905, 950, 1800), 0.25);
  assert.equal(wordHeat(1905, 1700, 1800), 0);
  assert.equal(wordHeat(2010, 950, 1800), 0);
  assert.equal(wordHeat(1010, 950, 1800), 1);
});

test('picker cover is self-contained vector art with no embedded rasters', () => {
  const svg = readFileSync(new URL('../../web/src/img/modes/shadowplay.svg', import.meta.url), 'utf8');
  assert.match(svg, /<path\b/);
  assert.doesNotMatch(svg, /<image\b|<foreignObject|data:image|\.(?:avif|webp|jpe?g|png)\b/i);
});

test('all seven acts have valid palettes, distinct ids, and smooth crossfade blending', () => {
  assert.equal(SHADOWPLAY_SCENES.length, 7);
  const seenIds = new Set();
  for (const key of SHADOWPLAY_SCENES) {
    const meta = SCENE_META[key];
    assert.ok(meta && !seenIds.has(meta.id), `duplicate or missing meta for ${key}`);
    seenIds.add(meta.id);
    assert.ok(meta.actZh && meta.actEn && meta.tone);
    for (const ch of ['chamber', 'paperEdge', 'paperMid', 'paperCore', 'shadow', 'accent', 'frameWood', 'curtain']) {
      assert.equal(meta[ch].length, 3);
      for (const v of meta[ch]) assert.ok(Number.isFinite(v) && v >= 0 && v <= 1);
    }
  }
  assert.equal(getSceneMeta('nonexistent').key, 'bough');
  // Wings frameWood and chamber must stay crimson-dominant so poster corner captures remain scarlet.
  assert.ok(SCENE_META.wings.chamber[0] > SCENE_META.wings.chamber[1] * 3);
  assert.ok(SCENE_META.wings.frameWood[0] > SCENE_META.wings.frameWood[1] * 3);
  const mid = blendScenePalettes('bough', 'bridge', 0.5);
  assert.equal(mid.fromId, 0);
  assert.equal(mid.toId, 5);
  assert.equal(mid.frameWood.length, 3);
  assert.equal(mid.curtain.length, 3);
  assert.match(rgbCss(mid.paperCore, 0.5), /^rgb\(\d+ \d+ \d+ \/ 0\.500\)$/);
});

test('ordinary verse and rap-like timing cast all four sets without relying on keyword or chorus inference', () => {
  for (const spacing of [1950, 3150, 5700]) {
    const track = Array.from({ length: 36 }, (_, i) =>
      row('还记得那条街的花' + i, i * spacing, i * spacing + Math.min(1500, spacing - 80))
    );
    const cues = shadowScore(track);
    let cut = -Infinity;
    let scene;
    for (const c of cues) {
      if (c.scene === scene) continue;
      assert.ok(c.start - cut >= 2550, [c, cut]);
      if (c.start >= 21000) assert.ok(c.start - cut >= 6500 || cut < 18000, [c, cut]);
      cut = c.start;
      scene = c.scene;
    }
    for (const set of ['lantern', 'shoal', 'bridge', 'snow']) {
      assert.ok(cues.some((c) => c.scene === set), [spacing, set]);
    }
    assert.deepEqual(shadowScore(track), cues);
  }
});

test('no set switches during chained held single characters, including within the expanded rotation', () => {
  const long = Array.from({ length: 11 }, (_, i) => row('过往的歌只剩下一地灯光' + i, i * 3400, i * 3400 + 3000));
  const flicks = Array.from({ length: 60 }, (_, i) => row('呀', 39000 + i * 220, 39000 + i * 220 + 185));
  const c = shadowScore([...long, ...flicks]);
  assert.equal(new Set(c.slice(11).map((x) => x.scene)).size, 1);
  assert.equal(shadowAt(c, 40000).sceneStart, c[10].sceneStart);
});
