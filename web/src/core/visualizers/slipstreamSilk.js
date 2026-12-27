import { glide, sampleSlipstream, slipstreamField, streamDisplacement } from './slipstreamField.js';
import { drawSlipstreamInk } from './slipstreamType.js';

const THEMES = {
  north: {
    top: '#081515', middle: '#142523', falloff: '#070f11',
    dye: [
      ['#254a54', '#69b9a4', '#a9e5b3', '#e7f0bc'],
      ['#284553', '#497c96', '#79c9c7', '#d2eae9'],
      ['#583f37', '#bd815e', '#eacc90', '#f6e9b4'],
    ],
  },
};
const mix = (a, b, t) => a + (b - a) * t;

export function slipstreamSilk(ctx, layout, width, height, low = false) {
  const resolution = Math.min(low ? 242 : 352, Math.max(136, Math.round(width * .37)));
  const mh = Math.max(74, Math.round(resolution * height / width));
  const mask = document.createElement('canvas');
  mask.width = resolution;
  mask.height = mh;
  const ink = mask.getContext('2d', { willReadFrequently: true });
  ink.setTransform(resolution / width, 0, 0, mh / height, 0, 0);
  drawSlipstreamInk(ink, layout, '#fff');
  const rgba = ink.getImageData(0, 0, resolution, mh).data;
  const alpha = new Uint8Array(resolution * mh);
  for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[4 * i + 3];
  const solution = slipstreamField(alpha, resolution, mh, low);
  const scale = mh / height;
  const range = Math.min(mh * .265, Math.max(10, (layout.size * 1.21) * scale));
  const middle = layout.middle * scale;
  const paths = streamDisplacement(solution, middle, range, low ? 39 : 67);
  mask.width = mask.height = 0;
  const bounds = solution.bounds;
  return {
    paths, range, middle, width, height, low,
    w: resolution, h: mh, strength: bounds ? 1 : 0, components: solution.components,
    x0: bounds ? bounds.x0 / resolution : .42,
    x1: bounds ? bounds.x1 / resolution : .58,
  };
}

/** Quiet room lighting with a fixed, fine-grain emulsion (not particles). */
export function paintSlipstreamRoom(ctx, width, height, low = false) {
  const t = THEMES.north;
  const base = ctx.createLinearGradient(0, 0, width * .64, height);
  base.addColorStop(0, t.top);
  base.addColorStop(.56, t.middle);
  base.addColorStop(1, t.falloff);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);
  const lamp = ctx.createRadialGradient(width * .62, height * .42, 0, width * .62, height * .42, width * .55);
  lamp.addColorStop(0, '#7c9d5a1d');
  lamp.addColorStop(.48, '#38888216');
  lamp.addColorStop(1, '#02080900');
  ctx.fillStyle = lamp;
  ctx.fillRect(0, 0, width, height);
  let seed = 904183;
  const seek = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const n = Math.min(low ? 2900 : 12000, Math.max(1300, Math.round(width * height / 70)));
  for (let k = 0; k < n; k++) {
    const x = seek() * width, y = seek() * height;
    ctx.fillStyle = k % 3 === 0 ? '#d6fff00b' : '#01040725';
    ctx.fillRect(x, y, Math.max(.3, seek() * 1.6), Math.max(.3, seek() * 1.6));
  }
}

function pathHeight(silk, x, rank) {
  const rankAt = Math.min(silk.paths.length - 1, Math.max(0, (rank + 1) * .5 * (silk.paths.length - 1)));
  const k = Math.floor(rankAt);
  const a = sampleSlipstream(silk.paths[k], x * (silk.w - 1));
  const b = sampleSlipstream(silk.paths[Math.min(k + 1, silk.paths.length - 1)], x * (silk.w - 1));
  return mix(a, b, rankAt - k) * silk.height / silk.h;
}

function surfaceY(silk, previous, settle, x, rank, phase, envelope, reduced) {
  let y = pathHeight(silk, x, rank);
  if (previous && settle < 1) y = mix(pathHeight(previous, x, rank), y, settle);
  const bank = silk.height / silk.h * silk.range;
  const before = glide((silk.x0 - x) / Math.max(.08, silk.x0));
  const after = glide((x - silk.x1) / Math.max(.08, 1 - silk.x1));
  // Bow the free cloth near the ends, but don't bend it through the glyph stencil.
  const drift = reduced ? 0 : Math.sin(x * 5 - phase) * .114;
  const middle = silk.middle * silk.height / silk.h;
  const keepTogether = .66 * glide(before * 1.52) + .94 * glide(after * 1.65);
  const bow = (-.62 + envelope * .16 + drift) * before +
    (.52 - envelope * .27 + drift) * after;
  return mix(y, middle, keepTogether) + bank * bow;
}

function ribbonPath(ctx, sample, a, b, width, segments) {
  ctx.beginPath();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const y = sample(t, a);
    if (i === 0) ctx.moveTo(0, y);
    else ctx.lineTo(t * width, y);
  }
  if (b == null) return;
  for (let i = segments; i >= 0; i--) {
    const t = i / segments;
    ctx.lineTo(t * width, sample(t, b));
  }
  ctx.closePath();
}

function sheeting(ctx, sample, x0, x1, phase, width, segments, pigment, opacity, low) {
  const half = (x1 - x0) * .5;
  if (half < .004 || opacity <= .01) return;
  const gradient = ctx.createLinearGradient(0, 0, width, 0);
  gradient.addColorStop(0, pigment[0] + '00');
  gradient.addColorStop(.15, pigment[0] + '9c');
  const silkFront = .28 + ((phase * .117) % 1) * .45;
  gradient.addColorStop(Math.max(.19, silkFront - .22), pigment[1] + 'bb');
  gradient.addColorStop(silkFront, pigment[2] + 'e9');
  gradient.addColorStop(Math.min(.83, silkFront + .23), pigment[1] + 'b8');
  gradient.addColorStop(.87, pigment[0] + '84');
  gradient.addColorStop(1, pigment[0] + '00');

  ctx.globalAlpha = opacity * .24;
  ctx.fillStyle = gradient;
  ribbonPath(ctx, sample, x0 - half * .25, x1 + half * .25, width, segments);
  ctx.fill();

  ctx.globalAlpha = opacity * .60;
  ribbonPath(ctx, sample, x0, x1, width, segments);
  ctx.fill();

  const gleam = .20 + ((phase * .162) % 1) * .61;
  const silk = ctx.createLinearGradient(0, 0, width, 0);
  silk.addColorStop(0, pigment[0] + '00');
  silk.addColorStop(.13, pigment[1] + '65');
  silk.addColorStop(Math.max(.145, gleam - .16), pigment[2] + 'b3');
  silk.addColorStop(gleam, pigment[3] + 'fc');
  silk.addColorStop(Math.min(.88, gleam + .13), pigment[2] + '9a');
  silk.addColorStop(.91, pigment[1] + '4a');
  silk.addColorStop(1, pigment[0] + '00');
  const ridges = low ? 7 : 14;
  ctx.strokeStyle = silk;
  for (let k = 0; k < ridges; k++) {
    const p = (k + .43) / ridges;
    ctx.lineWidth = k % 5 === 0 ? 1.24 : .43 + .18 * Math.sin(k * 7.1) ** 2;
    ctx.globalAlpha = opacity * (.33 + Math.sin(p * Math.PI) * .48) * (k % 5 === 0 ? 1 : .63);
    const woven = p ** 1.23 + Math.sin(k * 8.3) * .024;
    const rank = mix(x0, x1, woven);
    ribbonPath(ctx, (x, b) => sample(x, b + Math.cos(x * 17 + k + phase * .64) * half * .055),
      rank, null, width, segments);
    ctx.stroke();
  }

  ctx.globalAlpha = opacity * .44;
  ctx.lineWidth = .6;
  ctx.strokeStyle = silk;
  ribbonPath(ctx, sample, x0, null, width, segments);
  ctx.stroke();
}

export function paintSlipstream(ctx, silk, seconds, options = {}) {
  if (!silk) return;
  const { width, low } = silk;
  const energy = glide(options.energy ?? 0);
  const retreat = glide(options.retreat ?? 0);
  const reduced = Boolean(options.reduced);
  const settle = reduced ? 1 : glide(options.settle ?? 1);
  const reveal = silk.strength * (1 - retreat * .91);
  const phase = reduced ? 1.15 : seconds * 1.15;
  const segments = Math.min(low ? 106 : 182, silk.w);
  if (reveal <= .02) return;
  const at = (x, rank) => surfaceY(silk, options.previous, settle, x, rank, phase, energy, reduced);
  const dye = THEMES.north.dye;
  ctx.save();
  sheeting(ctx, at, -.168 - energy * .35, -.034 - energy * .096, phase, width, segments, dye[0], reveal, low);
  sheeting(ctx, at, .019 + energy * .045, .129 + energy * .251, phase + .9, width, segments, dye[1], reveal * .94, low);
  if (energy > .11) {
    sheeting(ctx, at, -.088 - energy * .087, -.018 - energy * .023,
      phase + 2.45, width, segments, dye[2], reveal * energy * .62, low);
  }
  ctx.restore();
}
