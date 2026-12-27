import test from 'node:test';
import assert from 'node:assert/strict';
import { pickDiffractionEdge, slabDisplacement, slitIntensity } from '../../web/src/core/visualizers/prism/prismOptics.js';

test('Glass displacement is symmetric, bounded and proportional to thickness', () => {
    assert.equal(slabDisplacement(0, 6), 0);
    assert.equal(slabDisplacement(0.8, 0), 0);
    const d = slabDisplacement(0.65, 6);
    assert.ok(d > 0 && d < slabDisplacement(0.8, 6));
    assert.equal(slabDisplacement(-0.65, 6), -d);
    assert.equal(slabDisplacement(0.65, 12), 2 * d);
    assert.ok(slabDisplacement(Math.PI / 2, 6) < 6);
});

test('Slit diffraction has a white centre and wavelength-dependent minima', () => {
    for (const wavelength of [455, 540, 650]) {
        assert.equal(slitIntensity(0, wavelength), 1);
        assert.ok(slitIntensity(wavelength / 540, wavelength) < 1e-10);
        assert.equal(slitIntensity(-0.6, wavelength), slitIntensity(0.6, wavelength));
    }
    assert.ok(slitIntensity(0.6, 650) > slitIntensity(0.6, 455));
});

test('Reflection stays on a single visible edge away from the optical centre', () => {
    const offscreen = { x1: -2, x2: -1, y1: 0, y2: 1 };
    const edge = { x1: 0.2, x2: 0.2, y1: 0.1, y2: 0.9 };
    const middle = { ...edge, x1: 1, x2: 1 };
    assert.equal(pickDiffractionEdge([offscreen], 2), null);
    assert.equal(pickDiffractionEdge([middle, edge, offscreen], 2), edge);
});
