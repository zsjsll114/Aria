/** Check the palette against the nominal shadow colour. A feathered shadow's
 * actual alpha varies by glyph, so this does not guarantee contrast on every pixel. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../web/src/styles/diorama-lyrics.css', import.meta.url), 'utf8');
const section = selector => {
    const found = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(m =>
        m[1].trim().endsWith(selector) && m[2].includes('--caption-paper:'));
    assert.ok(found, selector);
    return found[2];
};
const value = (block, key) => {
    const prop = block.match(new RegExp(key + ':\\s*([^;]+);'));
    assert.ok(prop, key);
    return prop[1].trim();
};
const rgb = hex => hex.slice(1).match(/../g).map(pair => parseInt(pair, 16));
const mix = (a, b, t) => a.map((v, i) => v * t + b[i] * (1 - t));
function luminance(rgbValue) {
    const linear = rgbValue.map(v => v / 255).map(v =>
        v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}
function contrast(a, b) {
    const x = luminance(a), y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const dark = section('.diorama-lyrics'), light = section('.is-light-scene .diorama-lyrics');
const coverage = Number(value(dark, '--caption-wash').match(/(\d+)%/)[1]) / 100;
const weight = name => Number(value(css, name).match(/(\d+)%/)[1]) / 100;
for (const [name, block, endpoint] of [['night', dark, 255], ['day', light, 0]]) {
    test(`Both dioramas: ${name} caption palette contrasts with its shadow`, () => {
        const paper = value(block, '--caption-paper').split(/\s+/).map(Number);
        const bg = mix(paper, [endpoint, endpoint, endpoint], coverage);
        const ink = rgb(value(block, '--caption-ink')), glint = rgb(value(block, '--caption-glint'));
        for (const key of ['ink', 'rest', 'near', 'far', 'sub']) {
            assert.ok(contrast(rgb(value(block, '--caption-' + key)), bg) >= 4.5, key);
        }
        const extreme = Array(3).fill(255 - endpoint);
        assert.ok(contrast(mix(extreme, ink, weight('--caption-fill')), bg) >= 4.5, 'custom colour');
        assert.ok(contrast(mix(extreme, glint, weight('--caption-emphasis')), bg) >= 4.5, 'mood colour');
    });
}

test('Current and context lines do not paint rectangles behind the glyphs', () => {
    for (const [, selector, block] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (/\.diorama-(current|context|active)\b/.test(selector)) {
            assert.doesNotMatch(block, /(?:background(?:-color)?|box-shadow)\s*:/);
        }
    }
    assert.match(css, /\.diorama-active\s*\{[^}]*filter:\s*drop-shadow/);
});
test('Timed fills stay glyph-clipped and the far rows are not dimmed twice', () => {
    assert.match(css, /\.diorama-context \.diorama-far\s*\{[^}]*color: var\(--caption-far\);\s*opacity: 1/);
    assert.match(css, /var\(--caption-emphasis\) var\(--vox-p\), var\(--caption-rest\) var\(--vox-p\)/);
    assert.match(css, /\.diorama-active \.hako-u\.is-emotion\s*\{\s*--hako-fill: color-mix/);
});

test('Relative colour keeps the requested hue with a contrast-safe lightness interval', () => {
    const shades = [...css.matchAll(/--caption-min-l:\s*(\d+);\s*--caption-max-l:\s*(\d+);/g)];
    assert.equal(shades.length, 2);
    const bg = (block, endpoint) => mix(value(block, '--caption-paper').split(/\s+/).map(Number), Array(3).fill(endpoint), coverage);
    const darkMin = Number(shades[0][1]) / 100, lightMax = Number(shades[1][2]) / 100;
    // At a given HSL lightness, saturated blue is the darkest, yellow the brightest.
    assert.ok(contrast([255*(2*darkMin-1), 255*(2*darkMin-1), 255], bg(dark, 255)) >= 4.5);
    assert.ok(contrast([510*lightMax, 510*lightMax, 0], bg(light, 0)) >= 4.5);
});
