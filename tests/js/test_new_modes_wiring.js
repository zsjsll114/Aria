/* ============================================================
 * tests/js/test_new_modes_wiring.js — 「浮墨 · Sumi」「机械诗 · Automaton」全链路接线与配置单测
 * ============================================================ */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { APPEARANCE_MODE_MAP, collectSchemaModeVars } from '../../web/src/config/appearanceSchema.js';
import { DEFAULT_SETTINGS } from '../../web/src/config/defaults.js';
import { MODE_FIELDS_BY_MODE, VIEW_MODES } from '../../web/src/core/vfxRecipe.js';
import { FULL_BLEED_MODES } from '../../web/src/core/lyricPoster.js';
import { VisualizerManager } from '../../web/src/core/visualizers/VisualizerManager.js';
import { SUMI_PALETTES, resolveSumiPalette, isCjkDominant } from '../../web/src/core/visualizers/sumi/sumiPalettes.js';
import { tokenizeSumiText, buildSumiLineUnits } from '../../web/src/core/visualizers/SumiVisualizer.js';
import { AUTOMATON_THEMES, resolveAutomatonTheme } from '../../web/src/core/visualizers/automaton/automatonThemes.js';

const REPO = path.resolve(import.meta.dirname, '../..');
const HTML = fs.readFileSync(path.join(REPO, 'web/index.html'), 'utf8');
const PREVIEW = fs.readFileSync(path.join(REPO, 'web/src/core/previewEngine.js'), 'utf8');
const READABILITY = fs.readFileSync(path.join(REPO, 'web/src/app/283-readability.js'), 'utf8');

const NEW_MODES = [
    { id: 'sumi', label: '浮墨 · Sumi', css: 'web/src/styles/sumi.css' },
    { id: 'automaton', label: '机械诗 · Automaton', css: 'web/src/styles/automaton.css' },
];

test('NM1 三套新模式卡片 / Schema / 样式表 / 懒加载 / 预览 / 配方全链路闭环', () => {
    const mgr = new VisualizerManager();
    for (const m of NEW_MODES) {
        assert.ok(HTML.includes(`class="view-mode-card" data-mode="${m.id}"`), `index.html 缺 ${m.id} 卡片`);
        assert.ok(HTML.includes(`src/styles/${m.id}.css`), `index.html 缺 ${m.id}.css 引用`);
        assert.ok(APPEARANCE_MODE_MAP[m.id], `appearanceSchema 缺 ${m.id}`);
        assert.equal(APPEARANCE_MODE_MAP[m.id].label, m.label);
        assert.ok(VIEW_MODES.includes(m.id), `VIEW_MODES 缺 ${m.id}`);
        assert.equal(mgr.has(m.id), true, `VisualizerManager 未注册 ${m.id}`);
        assert.ok(PREVIEW.includes(`${m.id}:`) && PREVIEW.includes(`'view-${m.id}'`), `previewEngine 未接线 ${m.id}`);
        assert.ok(READABILITY.includes(`'view-${m.id}'`), `283-readability 缺 view-${m.id}`);
        assert.ok(FULL_BLEED_MODES.has(m.id), `FULL_BLEED_MODES 缺 ${m.id}`);

        const schemaVars = collectSchemaModeVars(m.id);
        assert.ok(schemaVars.length >= 8, `${m.id} 控件数偏少: ${schemaVars.join(', ')}`);
        const missingInRecipe = schemaVars.filter((v) => !MODE_FIELDS_BY_MODE[m.id].includes(v));
        assert.deepEqual(missingInRecipe, [], `${m.id} 控件键未进入 MODE_FIELDS_BY_MODE: ${missingInRecipe.join(', ')}`);

        const defaultKeys = Object.keys(DEFAULT_SETTINGS.modeSettings[m.id] || {});
        const missingDefault = defaultKeys.filter((k) => !MODE_FIELDS_BY_MODE[m.id].includes(k));
        assert.deepEqual(missingDefault, [], `${m.id} 默认键未进入 MODE_FIELDS_BY_MODE: ${missingDefault.join(', ')}`);
    }
});

test('NM2 三套新模式 CSS 满足全屏舞台不变量与 #ariaRoot 性能降级', () => {
    for (const m of NEW_MODES) {
        const css = fs.readFileSync(path.join(REPO, m.css), 'utf8');
        assert.match(css, new RegExp(`\\.view-${m.id}[\\s\\S]{0,180}\\.player-controls-wrapper`), `${m.id} 未隐藏播放列`);
        assert.match(css, new RegExp(`\\.view-${m.id}[\\s\\S]{0,180}\\.lyrics-area-wrapper`), `${m.id} 未隐藏原歌词列`);
        assert.match(css, new RegExp(`\\.view-${m.id}\\s+\\.bottom-control-bar[\\s\\S]{0,160}display:\\s*flex`), `${m.id} 未显示底栏`);
        assert.match(css, new RegExp(`\\.view-${m.id}\\s+\\.top-action-buttons[\\s\\S]{0,160}display:\\s*flex`), `${m.id} 未显示右上角按钮`);
        assert.match(css, /html#ariaRoot\.is-software-renderer[\s\S]{0,320}backdrop-filter:\s*none/, `${m.id} 缺 #ariaRoot 软件渲染降级`);
    }
});

test('NM3 色板/世界/涂装解析与语种排版检测确定性', () => {
    for (const k of Object.keys(SUMI_PALETTES)) {
        assert.equal(resolveSumiPalette(k).key, k);
    }
    assert.equal(resolveSumiPalette('auto', { title: '月夜雨声' }).key, 'moonink');
    assert.equal(resolveSumiPalette('auto', { title: '青绿山水卷' }).key, 'celadon');
    assert.equal(isCjkDominant([{ original: '青山一道同云雨' }, { original: '明月何曾是两乡' }]), true);
    assert.equal(isCjkDominant([{ original: 'Dancing in the moonlight tonight' }]), false);

    for (const k of Object.keys(AUTOMATON_THEMES)) {
        assert.equal(resolveAutomatonTheme(k).key, k);
    }
    assert.equal(resolveAutomatonTheme('auto', { title: 'Neon Cyber Night' }).key, 'nixie');
    assert.equal(resolveAutomatonTheme('auto', { title: 'Morning Sun Clean' }).key, 'bauhaus');
});

test('NM4 浮墨中英双语分词与空格保留（不吞空格、不把英文拆字母）', () => {
    // 1. 纯英文无 words 数组：按完整单词切分，保留独立 isSpace 槽位与后置标点
    const enUnits = buildSumiLineUnits({ original: "Mountains veiled in misty rain, don't fade." }, 0, 4000);
    const enVisible = enUnits.filter((u) => !u.isSpace).map((u) => u.text);
    const enSpaces = enUnits.filter((u) => u.isSpace);
    assert.deepEqual(enVisible, ['Mountains', 'veiled', 'in', 'misty', 'rain,', "don't", 'fade.']);
    assert.equal(enSpaces.length, 6, '英文 7 个词之间必须保留 6 个显式空格槽');

    // 2. 逐词英文 words 数组不含空格时自动补空格
    const unspacedWords = buildSumiLineUnits({
        original: 'Star light falls',
        words: [
            { text: 'Star', start: 0, end: 500 },
            { text: 'light', start: 500, end: 1100 },
            { text: 'falls', start: 1100, end: 1800 },
        ],
    }, 0, 1800);
    assert.equal(unspacedWords.map((u) => u.text).join(''), 'Star light falls');
    assert.equal(unspacedWords.filter((u) => u.isSpace).length, 2);

    // 3. 逐词英文 words 尾随空格拆分，避免 inline-block 吞空格
    const trailingWords = buildSumiLineUnits({
        original: 'Drifting clouds ',
        words: [
            { text: 'Drifting ', start: 0, end: 600 },
            { text: 'clouds ', start: 600, end: 1200 },
        ],
    }, 0, 1200);
    assert.deepEqual(trailingWords.map((u) => ({ t: u.text, s: u.isSpace })), [
        { t: 'Drifting', s: false },
        { t: ' ', s: true },
        { t: 'clouds', s: false },
    ]);

    // 4. 中英混排：汉字逐字切、英文整词保留
    const mixed = tokenizeSumiText('在 Midnight 听见 Rain');
    assert.deepEqual(mixed.filter((t) => !t.isSpace).map((t) => t.text), ['在', 'Midnight', '听', '见', 'Rain']);
    assert.equal(mixed.filter((t) => t.isSpace).length, 3);
});

test('NM5 样式卡片各自使用可离线加载的声明式插画，不引入新的渲染器资源', () => {
    const covers = new Set();
    for (const id of ['sumi', 'hakoniwa', 'weave', 'mist']) {
        const card = HTML.split('class="view-mode-card" data-mode="' + id + '"')[1]?.split('class="view-mode-info"')[0];
        assert.ok(card?.includes('view-mode-preview-' + id), id);
        const cssPath = path.join(REPO, 'web/src/styles', id + '.css');
        const css = fs.readFileSync(cssPath, 'utf8');
        const preview = css.split('.view-mode-preview-' + id)[1]?.split('}')[0];
        const asset = preview?.match(/url\(["']?([^"')]+\.svg)["']?\)/)?.[1];
        assert.ok(asset?.startsWith('../img/modes/'), id);
        const svg = fs.readFileSync(path.resolve(path.dirname(cssPath), asset), 'utf8');
        assert.match(svg, /<svg\b[^>]*viewBox=/, id);
        assert.doesNotMatch(svg, /<(?:script|foreignObject|image)\b|href=["'](?!#)/i, id);
        covers.add(svg);
    }
    assert.equal(covers.size, 4);
});
