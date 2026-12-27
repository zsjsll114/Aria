import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adaptEmotionColorForSurface,
  buildWordColorRanges,
  emotionWordsStamp,
  resolveActiveEmotionWords,
} from '../../web/src/core/visualizers/wordColoring.js';
import { layoutLinebreak } from '../../web/src/core/visualizers/linebreakType.js';

function restoreGlobal(t, key) {
  const prev = Object.getOwnPropertyDescriptor(globalThis, key);
  t.after(() => {
    if (prev) Object.defineProperty(globalThis, key, prev);
    else delete globalThis[key];
  });
}

test('resolveActiveEmotionWords respects global toggle, track-switch clear guard and all input shapes', (t) => {
  restoreGlobal(t, 'appSettings');
  restoreGlobal(t, 'aiEmotionWords');
  restoreGlobal(t, 'currentAiTheme');
  delete globalThis.appSettings;
  delete globalThis.aiEmotionWords;
  delete globalThis.currentAiTheme;

  const fromAi = resolveActiveEmotionWords({
    emotion_words: [
      { word: '星河', color: '#e03e3e' },
      '海风',
      { text: 'moonlight', color: '#abc' },
    ],
  }, '#d95b43');
  assert.deepEqual(fromAi, [
    { word: '星河', color: '#e03e3e' },
    { word: '海风', color: '#d95b43' },
    { word: 'moonlight', color: '#aabbcc' },
  ]);

  // 切歌清零 aiEmotionWords=[] 时不得把上一首 currentAiTheme 串台进来
  const staleTheme = { emotion_words: [{ word: '旧词', color: '#ff0000' }] };
  globalThis.currentAiTheme = staleTheme;
  globalThis.aiEmotionWords = [];
  assert.deepEqual(resolveActiveEmotionWords(staleTheme), []);
  assert.equal(emotionWordsStamp(staleTheme), '0');

  // 异步到达后立即可见并更新指纹
  globalThis.aiEmotionWords = [{ word: '渡船', color: '#2b8a6e' }];
  assert.equal(resolveActiveEmotionWords(staleTheme)[0].word, '渡船');
  assert.notEqual(emotionWordsStamp(staleTheme), '0');

  // 全局关闭情感词时返回空列表
  globalThis.appSettings = { lyrics: { emotionWords: false } };
  assert.deepEqual(resolveActiveEmotionWords({ emotion_words: [{ word: '星河', color: '#e03e3e' }] }), []);
});

test('adaptEmotionColorForSurface guarantees readable contrast on both light paper and dark glass', () => {
  // 亮黄在暖白宣纸上应加深，不得发白隐身
  const onLight = adaptEmotionColorForSurface('#fff275', { paperHex: '#f4ebd8', minContrast: 4.5 });
  const rL = parseInt(onLight.slice(1, 3), 16);
  const gL = parseInt(onLight.slice(3, 5), 16);
  const bL = parseInt(onLight.slice(5, 7), 16);
  assert.ok((rL + gL + bL) / 3 < 150, `Expected darkened yellow on light paper, got ${onLight}`);

  // 深蓝在暗蓝图/暗窗上应提亮，不得沉底
  const onDark = adaptEmotionColorForSurface('#102060', { paperHex: '#112c3a', minContrast: 4.5 });
  const rD = parseInt(onDark.slice(1, 3), 16);
  const gD = parseInt(onDark.slice(3, 5), 16);
  const bD = parseInt(onDark.slice(5, 7), 16);
  assert.ok(bD > 170 && (rD + gD + bD) / 3 > 120, `Expected lifted blue on dark paper, got ${onDark}`);
});

test('layoutLinebreak maps emotion ranges onto row coordinates cleanly without corrupting timing', () => {
  const ctx = {
    font: '',
    direction: 'ltr',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    measureText: (s) => ({
      width: Array.from(String(s || '')).length * 24,
      actualBoundingBoxAscent: 20,
      actualBoundingBoxDescent: 4,
    }),
  };
  const cue = {
    text: '星河落进海风里',
    shot: 'flight',
    words: [
      { at: 0, to: 2, start: 0, end: 800 },
      { at: 2, to: 4, start: 800, end: 1600 },
      { at: 4, to: 6, start: 1600, end: 2400 },
      { at: 6, to: 7, start: 2400, end: 3000 },
    ],
  };
  const frame = { width: 1200, height: 700, left: 100, right: 1100, top: 80, bottom: 620 };
  const layout = layoutLinebreak(ctx, cue, null, 'letter', frame, {
    emotionWords: [
      { word: '星河', color: '#e03e3e' },
      { word: '海风', color: '#2b8a6e' },
    ],
  });
  const emos = layout.rows.flatMap((r) => r.emotions || []);
  assert.equal(emos.length, 2);
  assert.equal(emos[0].color, '#e03e3e');
  assert.equal(emos[0].start, 0);
  assert.equal(emos[0].end, 800);
  assert.equal(emos[1].color, '#2b8a6e');
  assert.equal(emos[1].start, 1600);
  assert.equal(emos[1].end, 2400);
  assert.ok(emos[0].x1 > emos[0].x0 && emos[1].x1 > emos[1].x0);

  // 词边界校验：英文 emotion word 不得误命中子串
  const ranges = buildWordColorRanges('The starlight is a bright star', [{ word: 'star', color: '#e03e3e' }]);
  assert.equal(ranges.length, 1);
  assert.equal('The starlight is a bright star'.slice(ranges[0].startOffset, ranges[0].endOffset), 'star');
});
