/* The map is procedural. Check the geometry, not screenshots or browser fonts. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { contourPaths, heights, landformFor } from '../../web/src/core/visualizers/echoRelief.js';

function capturePaths(t) {
  const prior = globalThis.Path2D;
  globalThis.Path2D = class {
    segments = [];
    moveTo(x, y) { this.start = [x, y]; }
    lineTo(x, y) {
      this.segments.push([this.start, [x, y]]);
      this.start = [x, y];
    }
  };
  t.after(() => {
    if (prior) globalThis.Path2D = prior;
    else delete globalThis.Path2D;
  });
}

test('Echo Map: each song keeps its terrain on resampling; all six formations reach the visible chart', () => {
  const checked = new Set();
  for (let n = 0; n < 96; n++) {
    const seed = Math.imul(n, 0x45a2293) >>> 0;
    const kind = landformFor(seed);
    if (checked.has(kind)) continue;
    checked.add(kind);
    for (const [nx, ny] of [[80, 45], [36, 67]]) {
      const coarse = heights(nx, ny, seed), fine = heights(2 * nx, 2 * ny, seed);
      const north = coarse.subarray(0, (nx + 1) * Math.floor(ny * .56));
      assert.ok(Math.max(...north) > .36 && Math.min(...north) < -.1, kind);
      for (let j = 0; j <= ny; j++) {
        for (let i = 0; i <= nx; i++) {
          assert.equal(coarse[j * (nx + 1) + i], fine[2 * j * (2 * nx + 1) + 2 * i]);
        }
      }
    }
  }
  assert.deepEqual([...checked].sort(), ['archipelago', 'caldera', 'confluence', 'estuary', 'folds', 'highlands']);
});

test('Echo Map: nested shore, depth and hill curves have no unmatched interior ends', t => {
  capturePaths(t);
  const nx = 20, ny = 20;
  const z = Float32Array.from({ length: (nx + 1) * (ny + 1) }, (_, i) => {
    const x = i % (nx + 1) - 10, y = Math.floor(i / (nx + 1)) - 10;
    return .6117 - (x * x + y * y) * .011;
  });
  const paths = contourPaths(z, nx, ny, 1366, 768, 1, false);
  for (const path of Object.values(paths)) {
    assert.ok(path.segments.length);
    const ends = new Map();
    for (const segment of path.segments) {
      for (const [x, y] of segment) {
        assert.ok(x > 0 && x < 1366 && y > 0 && y < 768);
        const key = [x.toFixed(6), y.toFixed(6)].join('/');
        ends.set(key, (ends.get(key) || 0) + 1);
      }
    }
    assert.ok([...ends.values()].every(degree => degree === 2));
  }
  assert.ok(paths.minor.segments.length > paths.major.segments.length * 2);
});

test('Echo Map: small and economical plates reduce density, zero contrast retains just the original coast', t => {
  capturePaths(t);
  const z = heights(75, 44, 1832766046);
  const draw = (w, h, relief, low = false) => contourPaths(z, 75, 44, w, h, relief, low);
  const full = draw(1366, 768, 1);
  const small = draw(390, 700, 1);
  const cheap = draw(1366, 768, 1, true);
  const off = draw(1366, 768, 0);
  assert.deepEqual(off.coast, full.coast);
  assert.deepEqual(cheap.coast, full.coast);
  for (const key of ['major', 'minor', 'water']) {
    assert.equal(off[key].segments.length, 0);
    assert.ok(full[key].segments.length > cheap[key].segments.length);
    assert.ok(full[key].segments.length > small[key].segments.length);
  }
});

test('Echo Map: open straits at a saddle are not sealed by the tallest corner', t => {
  capturePaths(t);
  // The mean is positive, but the two negative corners own the saddle.
  const sheet = [1, -.4, -.4, .01];
  for (const sign of [1, -1]) {
    const { coast } = contourPaths(sheet.map(v => v * sign), 1, 1, 10, 10, 0, false);
    assert.equal(coast.segments.length, 2);
    const [[top, left], [bottom, right]] = coast.segments;
    assert.deepEqual([top[1], left[0], bottom[1], right[0]], [0, 0, 10, 10]);
  }
  const flat = contourPaths([0, 0, 0, 0], 1, 1, 10, 10, 1, false);
  assert.ok(Object.values(flat).every(path => path.segments.length === 0));
});
