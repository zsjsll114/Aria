/**
 * Screened stream function solved against the shaped glyph alpha mask.
 * A solid outline is an equipotential (no through-flow). Streamlines split
 * around solid strokes, and the weak far-field term makes them meet downstream.
 */
export const saturate = x => Math.min(1, Math.max(0, x));
export const glide = x => {
  const t = saturate(x);
  return t * t * (3 - 2 * t);
};

function dilate(alpha, w, h) {
  const solid = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const a = alpha[p];
      // Keep counters open. Only one pixel of padding on mostly opaque ink.
      if (a > 56 || Math.max(alpha[p - 1], alpha[p + 1], alpha[p - w], alpha[p + w]) > 184) solid[p] = 1;
    }
  }
  return solid;
}

export function slipstreamField(alpha, w, h, low = false) {
  const solid = dilate(alpha, w, h);
  const value = new Float32Array(solid.length);
  const ids = new Int32Array(solid.length);
  const queue = new Int32Array(solid.length);
  let x0 = w, x1 = 0, y0 = h, y1 = 0;
  let id = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      value[p] = y;
      if (solid[p]) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
    }
  }
  if (!x1) return { value, w, h, solid, bounds: null, components: 0 };
  for (let p = 0; p < solid.length; p++) {
    if (!solid[p] || ids[p]) continue;
    ids[p] = ++id;
    queue[0] = p;
    let head = 0, tail = 1;
    let top = h, bottom = 0;
    while (head < tail) {
      const at = queue[head++];
      const row = (at / w) | 0;
      top = Math.min(top, row);
      bottom = Math.max(bottom, row);
      // The zero-valued perimeter makes all four neighbors valid here.
      const neighbors = [at - 1, at + 1, at - w, at + w];
      for (const near of neighbors) {
        if (!solid[near] || ids[near]) continue;
        ids[near] = id;
        queue[tail++] = near;
      }
    }
    const anchor = (top + bottom) * .5;
    for (let q = 0; q < tail; q++) value[queue[q]] = anchor;
  }
  const pad = Math.max(13, Math.ceil(h * .275));
  const left = Math.max(1, x0 - pad), right = Math.min(w - 2, x1 + pad);
  const top = Math.max(1, y0 - pad), bottom = Math.min(h - 2, y1 + pad);
  const spring = .019;
  const inv = 1 / (4 + spring);
  // Red-black relaxation keeps the two sides of intersecting strokes symmetric.
  const passes = low ? 48 : 89;
  for (let i = 0; i < passes; i++) {
    for (let phase = 0; phase < 2; phase++) {
      for (let y = top; y <= bottom; y++) {
        const row = y * w;
        for (let x = left + ((left + y + phase) & 1); x <= right; x += 2) {
          const p = row + x;
          if (!solid[p]) {
            const wanted = (value[p - 1] + value[p + 1] + value[p - w] + value[p + w] + spring * y) * inv;
            value[p] += 1.67 * (wanted - value[p]);
          }
        }
      }
    }
  }
  return { value, w, h, solid, bounds: { x0, x1, y0, y1 }, components: id };
}

/** Resolve the nearest continuation, not just the first contour in a column. */
export function traceSlipstream(field, level) {
  const { value, w, h } = field;
  const path = new Float32Array(w);
  let last = level;
  for (let x = 0; x < w; x++) {
    let current = level, best = Infinity;
    for (let y = 0; y < h - 1; y++) {
      const a = value[y * w + x], b = value[(y + 1) * w + x];
      if (a > level || b < level || b <= a + 1e-5) continue;
      const cross = y + (level - a) / (b - a);
      const error = Math.abs(cross - last) + .13 * Math.abs(cross - level);
      if (error < best) { best = error; current = cross; }
    }
    path[x] = last = current;
  }
  return path;
}

export function streamDisplacement(field, center, span, count) {
  return Array.from({ length: count }, (_, i) => {
    const u = count > 1 ? i / (count - 1) : .5;
    const level = Math.min(field.h - 1.1, Math.max(.1, center + (u * 2 - 1) * span));
    return traceSlipstream(field, level);
  });
}

/** Small backward and forward edge blend, retaining actual concavities. */
export function sampleSlipstream(path, x) {
  const at = Math.min(path.length - 1, Math.max(0, x));
  const i = Math.floor(at), t = at - i;
  const b = path[Math.min(path.length - 1, i + 1)];
  return path[i] + (b - path[i]) * t;
}
