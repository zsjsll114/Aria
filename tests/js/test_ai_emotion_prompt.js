/* ============================================================
 * tests/js/test_ai_emotion_prompt.js — AI 情感词配色提示词约束单测
 *
 * 用户投诉「AI 生成的情感词颜色全都很丑、不高级、太同质化」。
 * 旧提示词颜色约束只有一句「悲伤→冷蓝/热情→暖红/希望→黄绿」，
 * 无任何饱和度/亮度/色相间隔数值约束，示例 #FF6B6B 本身是高饱和荧光色。
 * 这里钉住两条提示词路径（buildEmotionSystemPrompt + buildSystemPrompt）
 * 都带上高级感色板约束，且移除荧光示例。
 * ============================================================ */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildEmotionSystemPrompt,
    buildSystemPrompt,
    computeEmotionWordQuota,
    enforceEmotionWordQuota,
} from '../../web/src/core/aiAnalyzer.js';

const REPO = path.resolve(import.meta.dirname, '../..');
const SRC = fs.readFileSync(path.join(REPO, 'web/src/core/aiAnalyzer.js'), 'utf8');

test('PR1 饱和度上限约束（S≤0.75，去荧光）两条路径都有', () => {
    const hits = SRC.split('饱和度不超过 75%').length - 1;
    assert.ok(hits >= 2, '两条提示词路径都要带饱和度约束，实际: ' + hits);
});

test('PR2 亮度可读带约束（52%~80%）两条路径都有', () => {
    const hits = SRC.split('52%~80%').length - 1;
    assert.ok(hits >= 2, '缺亮度可读带约束，实际: ' + hits);
});

test('PR3 色相间隔约束（≥28°，去同质化）两条路径都有', () => {
    const hits = SRC.split('色相两两间隔至少 28°').length - 1;
    assert.ok(hits >= 2, '缺色相间隔约束，实际: ' + hits);
});

test('PR4 以 primary_color 为锚派生整组色板（色彩叙事）', () => {
    assert.ok(SRC.includes('以 primary_color 为锚'), '缺整组色板协调约束');
});

test('PR5 移除荧光示例 #FF6B6B，换低饱和高级感示例', () => {
    assert.ok(!SRC.includes('#FF6B6B'), '荧光示例仍在诱导同质化');
    assert.ok(SRC.includes('#8FA8B8'), '缺低饱和高级感示例');
});

test('PR6 归一化机制接进摄入链路（清洗步 + 流式路径，非死代码）', () => {
    const ai = fs.readFileSync(path.join(REPO, 'web/src/services/aiAnalyzer.js'), 'utf8');
    assert.ok(ai.includes("import { normalizeEmotionColor } from '../utils/colorUtils.js'"), 'services/aiAnalyzer 没 import 归一化');
    assert.ok(ai.includes('color: normalizeEmotionColor(ew.color)'), '清洗步没归一化情感词色');
    assert.ok(ai.includes("normalizeEmotionColor((w && w.color) || '#ff2a6d')"), '流式路径没归一化');
});

test('PR7 纯音乐（如“纯音乐 请欣赏”）配额为 0 且强制清空 AI 多给的情感词', () => {
    for (const sample of [
        'L0 [1000ms] 纯音乐，请欣赏',
        '[00:00.00]此歌曲为没有填词的纯音乐，请您欣赏',
        'L0 作词：某人\nL1 作曲：某人\nL2 纯音乐 请欣赏\nL3 ♪',
        '   ',
    ]) {
        const q = computeEmotionWordQuota(sample);
        assert.equal(q.tier, 'none', `应识别为无歌词纯音乐: ${sample}`);
        assert.equal(q.min, 0);
        assert.equal(q.max, 0);
        const filtered = enforceEmotionWordQuota([
            { word: '纯音乐', color: '#8FA8B8' },
            { word: '请欣赏', color: '#C98A7D' },
        ], sample);
        assert.deepEqual(filtered, [], '纯音乐必须过滤成空数组');
    }
    const p1 = buildSystemPrompt({ lyricsText: 'L0 [1000ms] 纯音乐，请欣赏' });
    const p2 = buildEmotionSystemPrompt({ lyricsText: 'L0 [1000ms] 纯音乐，请欣赏' });
    assert.ok(p1.includes('必须返回空数组 []'), 'buildSystemPrompt 未注入纯音乐零配额约束');
    assert.ok(p2.includes('必须返回空数组 []'), 'buildEmotionSystemPrompt 未注入纯音乐零配额约束');
    assert.ok(!p1.includes('至少 20 个') && !p2.includes('至少 20 个'), '提示词不得再硬编码至少 20 个');
});

test('PR8 按歌词有效字数分级配额，短歌词不被花哨拆词', () => {
    const microLyrics = 'L0 晚风轻轻吹过树梢\nL1 路灯慢慢亮起温暖夜色'; // 18 effectiveChars
    const qMicro = computeEmotionWordQuota(microLyrics);
    assert.equal(qMicro.tier, 'micro');
    assert.ok(qMicro.max <= 4 && qMicro.min === 1);

    const manyWords = Array.from({ length: 12 }, (_, i) => ({ word: `词${i}`, color: '#8FA8B8' }));
    const enforcedMicro = enforceEmotionWordQuota([
        { word: '请欣赏', color: '#8FA8B8' },
        ...manyWords,
    ], microLyrics);
    assert.ok(enforcedMicro.length <= qMicro.max, '短句实得词数不得超出 micro 上限');
    assert.ok(!enforcedMicro.some(w => w.word === '请欣赏'), '短句应过滤提示词');

    const longLine = 'L0 夜空星星闪烁微光照亮远方归途的风与梦还有温柔的回忆在风中摇曳不停歇';
    const longLyrics = Array.from({ length: 20 }, (_, i) => `L${i} ${longLine}`).join('\n');
    const qLong = computeEmotionWordQuota(longLyrics);
    assert.equal(qLong.tier, 'long');
    assert.equal(qLong.min, 18);
    assert.equal(qLong.max, 36);
});