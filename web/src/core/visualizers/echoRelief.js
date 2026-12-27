/* Echo Map's topography is fixed to the song, never the clock or the paper.
   Coordinates here are fractions of the sheet; the lower third lives under
   the caption wash. Keep each formation's signature in the visible north. */
import { randomStream } from './echoRoute.js';

function noiseField(random) {
  const table = Float32Array.from({ length: 4096 }, () => random() - .5);
  const at = (i, j) => table[((j & 63) << 6) + (i & 63)];
  const fade = t => t * t * (3 - 2 * t);
  const lerp = (a, b, t) => a + (b - a) * t;
  return (x, y) => {
    const i = Math.floor(x), j = Math.floor(y);
    const u = fade(x - i), v = fade(y - j);
    return lerp(lerp(at(i, j), at(i + 1, j), u), lerp(at(i, j + 1), at(i + 1, j + 1), u), v);
  };
}

// Compact ridges and summits meet the underlying rock with zero slope.
function ridge(offset, width) {
  const d = offset / width;
  return Math.max(0, 1 - d * d) ** 2;
}

function hill(x, y, rx, ry) {
  const u = x / rx, v = y / ry;
  return Math.max(0, 1 - u * u - v * v) ** 2;
}

const formations = {
  estuary(x, y, phase) {
    const shore = x - .52 + .46 * (y - .38) + .14 * Math.sin(6.1 * y + phase);
    return .32 + .21 * hill(x - .18, y - .26, .26, .32)
      - .64 * ridge(shore, .105 + .15 * y);
  },

  caldera(x, y) {
    const u = 1.4 * (x - .5), v = y - .36;
    const r = Math.sqrt(u * u + v * v);
    return .19 + .34 * ridge(r - .31, .195) - .54 * ridge(r, .265)
      + .19 * hill(x - .68, y - .21, .16, .23) - .22 * hill(x - .32, y - .59, .16, .19);
  },

  archipelago(x, y) {
    // Offset chains and submerged saddles, not independent contour rings.
    return -.215 + .78 * hill(x - .16, y - .21, .27, .3)
      + .61 * hill(x - .32, y - .53, .19, .255)
      + .68 * hill(x - .51, y - .25, .165, .24)
      + .72 * hill(x - .84, y - .44, .275, .375)
      + .51 * hill(x - .77, y - .02, .175, .215)
      + .53 * hill(x - .57, y - .88, .25, .27);
  },

  folds(x, y, phase) {
    const v = y - .32 + .52 * (x - .5) + .05 * Math.sin(x * 7 + phase);
    return .18 + .42 * ridge(v, .17) + .31 * ridge(v + .34, .16)
      + .27 * ridge(v - .47, .22) - .43 * ridge(v - .205, .112);
  },

  confluence(x, y, phase) {
    const bend = .041 * Math.sin(11 * y + phase);
    const trunk = ridge(x - .31 - .39 * y + bend, .072 + .135 * y);
    const fork = ridge(x - .78 + .66 * y + bend, .098) * Math.min(1, ridge(y - .2, .46) * 1.9);
    return .27 + .26 * hill(x - .56, y - .13, .24, .33)
      + .18 * hill(x - .81, y - .42, .22, .36) - .65 * (trunk + fork - trunk * fork);
  },

  highlands(x, y) {
    return .16 + .46 * hill(x - .22, y - .33, .31, .38)
      + .55 * hill(x - .52, y - .145, .23, .31)
      + .4 * hill(x - .79, y - .38, .26, .31)
      - .59 * hill(x - .49, y - .424, .29, .195)
      - .39 * hill(x - .655, y - .55, .2, .24);
  },
};

const names = Object.keys(formations);
export function landformFor(seed) {
  const hash = Math.imul(seed ^ (seed >>> 16), 0x9e3779b1) >>> 0;
  return names[hash % names.length];
}

export function heights(nx, ny, seed) {
  const random = randomStream(seed);
  const noise = noiseField(random);
  const formation = formations[landformFor(seed)];
  const phase = random() * Math.PI * 2;
  const mirror = random() < .5;
  const size = Math.sqrt(nx * ny);
  const field = new Float32Array((nx + 1) * (ny + 1));
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      // Warp the sheet in two directions. Finer, oblique strata share that
      // displacement, so islands, depth soundings and treelines agree.
      const u = (.84 * i + .54 * j) / size;
      const v = (.84 * j - .54 * i) / size;
      const a = .14 * noise(3 * u, 3 * v) + .034 * noise(10 * u, 11 * v);
      const b = .16 * noise(3 * v, 4 * u) + .038 * noise(12 * v, 9 * u);
      const x = (mirror ? 1 - i / nx : i / nx) + a;
      const y = j / ny + b;
      const s = u + a * .65, t = v + b * .65;
      field[j * (nx + 1) + i] = formation(x, y, phase)
        + .25 * noise(4 * s, 5 * t) + .13 * noise(7 * s, 12 * t)
        + .058 * noise(17 * s, 25 * t) + .022 * noise(41 * s, 47 * t);
    }
  }
  return field;
}

// March only levels that cross each cell. Share four paths across all heights;
// major lines come last, so a hairline never buries a shoreline or an index.
export function contourPaths(z, nx, ny, w, h, relief, low) {
  const dx = w / nx, dy = h / ny;
  const interval = low ? .045 : Math.max(.026, .046 - Math.sqrt(w * h) * .00002);
  const index = interval < .035 ? 5 : 4;
  const coast = new Path2D(), water = new Path2D(), major = new Path2D(), minor = new Path2D();
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const idx = j * (nx + 1) + i;
      const a = z[idx], b = z[idx + 1], c = z[idx + nx + 2], d = z[idx + nx + 1];
      const min = Math.min(a, b, c, d), max = Math.max(a, b, c, d);
      if (!relief && (min >= 0 || max < 0)) continue;
      const start = relief ? Math.max(-8, Math.floor(min / interval) + 1) : 0;
      const end = relief ? Math.floor(max / interval) : 0;
      for (let k = start; k <= end; k++) {
        // Shallow depth curves get half the density of land; preserve open water.
        if (k < 0 && (k % 2 || k * interval < -.24)) continue;
        const path = k === 0 ? coast : k < 0 ? water : k % index ? minor : major;
        const t = k * interval;
        const x = i * dx, y = j * dy;
        const top = (a < t) !== (b < t), right = (b < t) !== (c < t);
        const bottom = (c < t) !== (d < t), left = (d < t) !== (a < t);
        const tx = top ? x + dx * (t - a) / (b - a) : x;
        const by = right ? y + dy * (t - b) / (c - b) : y;
        const bx = bottom ? x + dx * (t - d) / (c - d) : x;
        const ay = left ? y + dy * (t - a) / (d - a) : y;
        if (top) {
          path.moveTo(tx, y);
          if (right && left) {
            // Bilinear saddle: compare opposite corner products, not their
            // average. A narrow strait stays open even beside a tall peak.
            const toRight = (a - t) * (c - t) >= (b - t) * (d - t);
            path.lineTo(toRight ? x + dx : x, toRight ? by : ay);
            path.moveTo(bx, y + dy);
            path.lineTo(toRight ? x : x + dx, toRight ? ay : by);
          } else if (right) path.lineTo(x + dx, by);
          else if (bottom) path.lineTo(bx, y + dy);
          else path.lineTo(x, ay);
        } else if (right) {
          path.moveTo(x + dx, by);
          if (bottom) path.lineTo(bx, y + dy);
          else path.lineTo(x, ay);
        } else if (bottom) {
          path.moveTo(bx, y + dy);
          path.lineTo(x, ay);
        }
      }
    }
  }
  return { coast, water, major, minor };
}
