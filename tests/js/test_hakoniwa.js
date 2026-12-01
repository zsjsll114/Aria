/* ============================================================
 * tests/js/test_hakoniwa.js — 「箱庭 · Hakoniwa」核心逻辑与接入契约回归测试
 * ============================================================ */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const {
    HAKONIWA_SCENE_IDS,
    HAKONIWA_SCENE_META,
    resolveHakoniwaScene,
    pickNarrativeShot,
    buildHakoniwaLyricUnits,
    tokenizeBilingualText,
} = await import('../../web/src/core/visualizers/hakoniwa/sceneResolver.js');
const { VisualizerManager } = await import('../../web/src/core/visualizers/VisualizerManager.js');
const { DEFAULT_SETTINGS } = await import('../../web/src/config/defaults.js');
const { APPEARANCE_SECTIONS, collectSchemaModeVars } = await import('../../web/src/config/appearanceSchema.js');
const R = await import('../../web/src/core/vfxRecipe.js');

test('H1 手动场景覆盖与 AI/曲风自动匹配覆盖全部四套微缩世界', () => {
    for (const id of HAKONIWA_SCENE_IDS) {
        assert.equal(resolveHakoniwaScene(id, { title: '任意曲名' }), id);
        assert.ok(HAKONIWA_SCENE_META[id].zh && HAKONIWA_SCENE_META[id].en);
    }
    assert.equal(resolveHakoniwaScene('auto', { title: 'Rainy Midnight' }, { mood: '深夜 伤感' }), 'nightstop');
    assert.equal(resolveHakoniwaScene('auto', { title: 'Tokyo Metro' }, { genre: 'CityPop 电子' }), 'subway');
    assert.equal(resolveHakoniwaScene('auto', { title: 'Retro Arcade' }, { style: '复古 动漫 元气' }), 'corner');
    assert.equal(resolveHakoniwaScene('auto', { title: 'Spring Garden' }, { mood: '治愈 民谣 晴天' }), 'greenhouse');
    // 无关键词时确定性散列落入有效四场景之一
    const fallback = resolveHakoniwaScene('auto', { title: 'Untitled Track #42' }, null);
    assert.ok(HAKONIWA_SCENE_IDS.includes(fallback));
});

test('H2 叙事运镜机位：副歌直入特写机位(2)，前奏归位全景(0)', () => {
    assert.equal(pickNarrativeShot(-1, 10, false), 0);
    assert.equal(pickNarrativeShot(0, 10, false), 0);
    assert.equal(pickNarrativeShot(5, 20, true), 2);
    assert.equal(pickNarrativeShot(5, 20, false), 1);
    assert.equal(pickNarrativeShot(13, 20, false), 3);
});

test('H3 双语分词保留英文空格且零时长防除零 NaN', () => {
    const enUnits = buildHakoniwaLyricUnits(
        { original: 'Stay with me tonight' },
        1000,
        5000,
        new Set(['tonight'])
    );
    const joined = enUnits.map((u) => u.text).join('');
    assert.equal(joined, 'Stay with me tonight', '英文分词不得吞掉空格');
    assert.ok(enUnits.some((u) => u.isSpace), '应显式产出空格单元');
    assert.ok(enUnits.some((u) => u.text === 'tonight' && u.isEmotion), '情感词需正确标记');

    // 零时长单字防御（end 必须严格大于 start）
    const zeroUnits = buildHakoniwaLyricUnits(
        { original: '风', words: [{ text: '风', start: 2000, end: 2000 }] },
        2000,
        2000,
        new Set()
    );
    assert.equal(zeroUnits.length, 1);
    assert.ok(zeroUnits[0].end > zeroUnits[0].start, '单字时长需钳位防止除零 NaN');

    // 中英混排：汉字逐字、英文整词、空格显式保留
    const mixed = tokenizeBilingualText('在 Midnight 听见 Rain');
    assert.deepEqual(mixed.filter((t) => !t.isSpace).map((t) => t.text), ['在', 'Midnight', '听', '见', 'Rain']);
    assert.equal(mixed.filter((t) => t.isSpace).length, 3);

    // VisualizerManager 懒加载注册校验
    const mgr = new VisualizerManager();
    assert.equal(mgr.has('hakoniwa'), true);
});

test('H4 defaults / appearanceSchema / vfxRecipe 三方键完整同步且往返无损', () => {
    assert.ok(DEFAULT_SETTINGS.modeSettings.hakoniwa, 'defaults.js 应含 hakoniwa 默认配置');
    assert.ok(APPEARANCE_SECTIONS.hakoniwa, 'appearanceSchema 应含 hakoniwa 视觉工坊区块');
    const schemaVars = collectSchemaModeVars('hakoniwa');
    for (const k of ['hakoniwaScene', 'hakoniwaCamera', 'hakoniwaStyle', 'hakoniwaDensity', 'hakoniwaDiegetic', 'hakoniwaLyricPos']) {
        assert.ok(schemaVars.includes(k), `appearanceSchema 缺少 ${k}`);
        assert.ok(R.MODE_FIELDS_BY_MODE.hakoniwa.includes(k), `vfxRecipe 缺少 ${k}`);
    }
    const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    settings.modeSettings.hakoniwa.hakoniwaScene = 'subway';
    settings.modeSettings.hakoniwa.hakoniwaCamera = 'orbit';
    settings.modeSettings.hakoniwa.hakoniwaDiegetic = false;
    const recipe = R.collectRecipe(settings, 'hakoniwa');
    const back = R.decodeRecipe(R.encodeRecipe(recipe));
    assert.equal(back.ok, true, JSON.stringify(back.errors));
    assert.equal(back.recipe.mode, 'hakoniwa');
    assert.equal(back.recipe.modeSettings.hakoniwa.hakoniwaScene, 'subway');
    assert.equal(back.recipe.modeSettings.hakoniwa.hakoniwaCamera, 'orbit');
    assert.equal(back.recipe.modeSettings.hakoniwa.hakoniwaDiegetic, false);
});
