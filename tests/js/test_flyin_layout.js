import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planFlyinPhrases, getFlyinArchetype } from '../../web/src/core/flyinLayout.js';

function fromString(str, opts = {}) {
  const { emoWord = '', pauseAfterIdx = -1 } = opts;
  const chars = Array.from(str);
  const emoStart = emoWord ? str.indexOf(emoWord) : -1;
  const emoEnd = emoStart >= 0 ? emoStart + Array.from(emoWord).length : -1;
  let t = 1000;
  return chars.map((ch, i) => {
    if (pauseAfterIdx >= 0 && i === pauseAfterIdx + 1) t += 280;
    const start = t;
    const end = t + 140;
    t = end;
    return {
      text: ch,
      start,
      end,
      isSpace: /^\s+$/.test(ch),
      isEmotion: i >= emoStart && i < emoEnd,
      emotionId: (i >= emoStart && i < emoEnd) ? 'word-emotion-0' : '',
    };
  });
}

function joinGroups(tokens, groups) {
  return groups.map((g) => g.map((i) => tokens[i].text).join(''));
}

test('F1 极短句保持完整单行主句不硬拆', () => {
  const tokens = fromString('你的答案');
  const groups = planFlyinPhrases(tokens);
  assert.deepEqual(joinGroups(tokens, groups), ['你的答案']);
});

test('F2 中文空格停顿直接按自然气口拆成两行错落', () => {
  const tokens = fromString('向着风 拥抱彩虹');
  const groups = planFlyinPhrases(tokens);
  assert.deepEqual(joinGroups(tokens, groups), ['向着风', '拥抱彩虹']);
});

test('F3 无空格中等中文长句按自然语意边界灵活拆成 2~3 行（告别千篇一律全两行）', () => {
  const tokens = fromString('还有麻雀和我一起在北方');
  const groups = planFlyinPhrases(tokens);
  const rows = joinGroups(tokens, groups);
  assert.equal(rows.length, 3, `期望拆成 3 行，实际: ${JSON.stringify(rows)}`);
  assert.equal(rows.join(''), '还有麻雀和我一起在北方');
  assert.ok(rows.every((r) => r.length >= 2), '不得留下孤立单字');
});

test('F4 英文逗号从句按标点拆句且绝不截断英文单词', () => {
  const tokens = fromString('Birds of a feather, we should stick together');
  const groups = planFlyinPhrases(tokens);
  const rows = joinGroups(tokens, groups);
  assert.ok(rows.length >= 2 && rows.length <= 3, `期望 2~3 行，实际: ${JSON.stringify(rows)}`);
  assert.ok(rows[0].includes('feather,'), `首行应保留完整逗号短语，实际: ${rows[0]}`);
  for (const r of rows) {
    assert.ok(!/^[a-z]/.test(r) || r.startsWith('we ') || r.startsWith('should ') || r.startsWith('stick ') || r.startsWith('together'), `不得截断单词: ${r}`);
  }
});

test('F5 绝不把多字情感词劈成两半', () => {
  const tokens = fromString('我与星河共赴远方山海', { emoWord: '星河共赴' });
  const groups = planFlyinPhrases(tokens);
  const rows = joinGroups(tokens, groups);
  assert.ok(rows.some((r) => r.includes('星河共赴')), `情感词不得跨行劈断，实际: ${JSON.stringify(rows)}`);
});

test('F6 歌手换气停顿优先成为分段气口', () => {
  const tokens = fromString('今夜月色正好照亮归途', { pauseAfterIdx: 3 });
  const groups = planFlyinPhrases(tokens);
  assert.deepEqual(joinGroups(tokens, groups), ['今夜月色', '正好照亮归途']);
});

test('F7 心象构图原型提供确定性舞台倾角与阶梯错位', () => {
  const a0 = getFlyinArchetype(0, 2);
  const a1 = getFlyinArchetype(1, 2);
  assert.ok(Math.abs(a0.stageTilt) >= 2 && Math.abs(a0.stageTilt) <= 4.5);
  assert.notEqual(Math.sign(a0.stageTilt), Math.sign(a1.stageTilt), '相邻两句倾角交替，富于动感');
  assert.equal(a0.rows.length, 2);
  assert.notEqual(Math.sign(a0.rows[0].shiftPct), Math.sign(a0.rows[1].shiftPct), '上下行左右错落');
});

test('F8 不拆断紧连副词短语（我也还在路上 → 我也 / 还在路上）', () => {
  const tokens = fromString('我也还在路上');
  const groups = planFlyinPhrases(tokens);
  assert.deepEqual(joinGroups(tokens, groups), ['我也', '还在路上']);
});

test('F9 英文双逗号三段长句完整落在两处标点停顿处', () => {
  const tokens = fromString('Birds of a feather, we should stick together, I know');
  const groups = planFlyinPhrases(tokens);
  assert.deepEqual(joinGroups(tokens, groups), [
    'Birds of a feather,',
    'we should stick together,',
    'I know',
  ]);
});

test('F10 心象构图原型具备克制 3D 透视姿态且相邻句偏转交替', () => {
  const a0 = getFlyinArchetype(0, 2);
  const a1 = getFlyinArchetype(1, 2);
  assert.ok(Math.abs(a0.tiltX) > 0 && Math.abs(a0.tiltX) <= 4.5);
  assert.ok(Math.abs(a0.tiltY) >= 3 && Math.abs(a0.tiltY) <= 6.5);
  assert.notEqual(Math.sign(a0.tiltY), Math.sign(a1.tiltY), '相邻两句 3D 偏航交替呼吸');
});

test('F11 含两个中文空格停顿的歌词自然拆成 3 行', () => {
  const tokens = fromString('向着风 拥抱彩虹 勇敢向前走');
  const groups = planFlyinPhrases(tokens);
  assert.deepEqual(joinGroups(tokens, groups), ['向着风', '拥抱彩虹', '勇敢向前走']);
});

test('F12 含三处逗号的诗句完整拆成 4 行瀑布阶梯', () => {
  const tokens = fromString('风起，云涌，星落，海平');
  const groups = planFlyinPhrases(tokens);
  assert.deepEqual(joinGroups(tokens, groups), ['风起，', '云涌，', '星落，', '海平']);
});

test('F13 英文多从句长句按三处逗号完整拆成 4 行', () => {
  const tokens = fromString('Birds of a feather, we should stick together, I know, till the day I die');
  const groups = planFlyinPhrases(tokens);
  assert.deepEqual(joinGroups(tokens, groups), [
    'Birds of a feather,',
    'we should stick together,',
    'I know,',
    'till the day I die',
  ]);
});

test('F14 四行构图原型提供交替阶梯与完整 3D 姿态', () => {
  const a0 = getFlyinArchetype(0, 4);
  const a1 = getFlyinArchetype(1, 4);
  assert.equal(a0.rows.length, 4);
  assert.equal(a1.rows.length, 4);
  assert.notEqual(Math.sign(a0.stageTilt), Math.sign(a1.stageTilt));
  assert.ok(a0.rows.some((r) => r.hero));
  assert.ok(Math.abs(a0.rows[0].shiftEm) >= 1.5 && Math.abs(a0.rows[3].shiftEm) >= 1.5, '四行首尾应具备明显的 em 斜瀑错落');
  assert.notEqual(Math.sign(a0.rows[0].shiftEm), Math.sign(a0.rows[3].shiftEm));
  assert.notEqual(Math.sign(a0.rows[0].shiftEm), Math.sign(a1.rows[0].shiftEm));
  const t3 = getFlyinArchetype(2, 3);
  assert.ok(Math.abs(t3.rows[0].shiftEm) >= 1.0 && Math.abs(t3.rows[1].shiftEm) >= 1.0, '三行弧形构图应具备清晰 em 错位');
});

test('F15 12字无标点中文句与双段中长中文句均能自然拆出 3 行', () => {
  const g1 = planFlyinPhrases(fromString('你是我在黑暗里唯一的光芒'));
  assert.equal(g1.length, 3, `12字中文句期望 3 行，实际: ${JSON.stringify(joinGroups(fromString('你是我在黑暗里唯一的光芒'), g1))}`);

  const t2 = fromString('风吹过街道 我还在这里等你');
  const g2 = planFlyinPhrases(t2);
  assert.equal(g2.length, 3, `双段中长中文句期望 3 行，实际: ${JSON.stringify(joinGroups(t2, g2))}`);
});
