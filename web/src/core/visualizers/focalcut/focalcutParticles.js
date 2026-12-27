/*
 * Focal Cut's ink is part of a physical sheet, not of a camera setup.
 * Evaluate these trajectories from lyric time; never keep an emitter
 * running in wall-clock time or choose a new direction at a syllable cut.
 */
import { hashRand } from './focalcutWorld.js';

export const LYRIC_INK_DROP = 5;
const TAU = Math.PI * 2;
const TINY = /^(?:[、。，！？；：…,.!?;:\s]|[的了着啊]|the|and|a|an|of|to|in)$/iu;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function ease(lo, hi, v) {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Compile against the shared glyphs, not the word of only one spread leaf. */
export function compileLyricInk(cue) {
  const { bounds, glyphs } = cue.layout;
  if (cue.lineIndex < 0 || !glyphs.length) return null;
  const quiet = cue.edition === 'score' || cue.edition === 'quiet';
  const staccato = Boolean(cue.spread?.staccato);
  const start = cue.spread?.start ?? cue.visibleStart;
  const end = cue.spread?.end ?? cue.visibleEnd;
  const seed = cue.seed;
  const drift = [];
  const count = staccato ? 2 : quiet ? 3 : 6;

  // Alternate two edges, varied size and rhythm; no evenly-ringed wreath.
  for (let i = 0; i < count; i++) {
    const side = i % 2 ? -1 : 1;
    const slot = count < 4 ? (side > 0 ? .24 : .70) + (i === 2 ? .42 : 0) :
      [.22, .72, .79, .33, .51, .52][i];
    const phase = TAU * hashRand(seed + 193 * i + 13);
    const r = hashRand(17 * seed + 31 * i);
    const lateral = i >= 4;
    drift.push({
      along: lateral ? bounds.cy + (side * .23 + (r - .5) * .15) * bounds.h :
        bounds.minX + bounds.w * (slot + (r - .5) * .10),
      edge: lateral ? (side > 0 ? bounds.maxX : bounds.minX) : (side > 0 ? bounds.maxY : bounds.minY),
      lateral, side, phase, speed: .42 + .44 * hashRand(seed * 7 + 19 * i),
      distance: .42 + .32 * r + (i % 2 ? .05 : 0),
      radius: (quiet || staccato ? .042 : .068) + .046 * r,
      spot: i % 3 === 1 || (!quiet && i === 2),
    });
  }

  const traces = [];
  if (!staccato && !quiet && end - start > 1.55) {
    let open = Infinity, sungEnd = -Infinity;
    for (const glyph of glyphs) {
      open = Math.min(open, glyph.start);
      sungEnd = Math.max(sungEnd, glyph.end);
    }
    const span = Math.max(.1, sungEnd - open);
    let last = -Infinity;
    for (const aim of [.25, .69]) {
      // There is an onset behind each strike: prefer an emotional word,
      // then a real lyric nearest the phrase's two main stresses.
      let chosen = null, cost = Infinity;
      for (const g of glyphs) {
        const elapsed = g.start - open;
        const place = elapsed / span;
        if (elapsed < .28 || g.start - last < 1.5 || Math.abs(place - aim) > .28 ||
            end - g.start < .88 || TINY.test(g.ch)) continue;
        const dist = Math.abs(place - aim) - (g.isEmotion ? .09 : 0);
        if (dist >= cost) continue;
        chosen = g;
        cost = dist;
      }
      if (!chosen) continue;
      last = chosen.start;
      const i = traces.length;
      let side = chosen.y >= bounds.cy ? 1 : -1;
      if (i && traces[0].side === side) side *= -1;
      const sign = chosen.x >= bounds.cx ? -1 : 1;
      const len = 1.26 + .22 * hashRand(seed + i * 7);
      traces.push({
        x: clamp(chosen.x, bounds.minX + .19, bounds.maxX - .19),
        edge: side > 0 ? bounds.maxY : bounds.minY,
        start: chosen.start,
        life: Math.min(end - chosen.start, len),
        side, sign,
        length: clamp(bounds.w * .32, .7, 2.48),
        bend: .16 + .21 * hashRand(seed + i * 121),
      });
    }
  }
  // A short pair of charged drops follows each distinct sung onset.
  // Compile once per sheet, preserving the syllables of a split English
  // word but coalescing letters that share a timestamp.
  const onsets = [];
  if (!quiet && !staccato) {
    for (const g of glyphs) {
      if (TINY.test(g.ch) || g.start - (onsets.at(-1)?.start ?? -Infinity) < .16) continue;
      const side = g.y === bounds.cy ? (onsets.length % 2 ? -1 : 1) : Math.sign(g.y - bounds.cy);
      onsets.push({
        start: g.start, x: g.x, side,
        edge: side > 0 ? bounds.maxY : bounds.minY,
        reach: g.isEmotion ? .58 : .37 + .12 * hashRand(seed + onsets.length * 17),
      });
    }
  }
  return { start, end, drift, traces, quiet, staccato, onsets };
}

/**
 * Screen-space clipping is only a soft aperture: it never directs or
 * restarts an orbit. Preserve the lyric/controls, the contact proofs on a
 * woodcut, and the original side of a reversible split.
 */
export function inkAperture({camera, width, height, sideInset = 0}) {
  const roll = camera.roll || 0;
  const cos = Math.cos(roll), sin = Math.sin(roll);
  const pane = camera.split?.ratio || 1;
  const view = camera.viewH;
  const aspect = (width * pane) / height;
  const center = camera.center ?? .5, useful = camera.height || 1;
  const rim = Math.min(.20, sideInset / pane) + .018;
  // Only the outside edge shares space with the workspace controls.
  // The inner seam has a much smaller gutter.
  const leftRim = camera.split?.left ? .040 : rim;
  const rightRim = camera.split && !camera.split.left ? .040 : rim;
  const kind = Math.abs(camera.mask || 0);
  return (x, y, radius) => {
    const dx = x - camera.x, dy = y - camera.y;
    const u = (dx * cos + dy * sin) / (view * aspect);
    const v = ((dy * cos - dx * sin) / view + .5 - center) / useful;
    const xy = radius / view;
    const side = Math.min(.5 + u - leftRim, .5 - u - rightRim);
    let safe = Math.min(side - xy / aspect, (.475 - Math.abs(v)) * useful - xy);
    if (kind === 1) safe = Math.min(safe, .427 - Math.hypot(u * 1.10, v * .86) - xy);
    if (kind === 2) safe = Math.min(safe, (.355 - Math.abs(v)) * useful - xy);
    if (kind === 3) safe = Math.min(safe, .122 + .09 * Math.abs(v) - u * Math.sign(camera.mask) - xy);
    if (camera.print?.kind === 1 || (camera.print && width / height < 1.18)) {
      safe = Math.min(safe, (.21 + v) * useful - xy);
    }
    // A cropped foil has its own graphic weight; keep dust out of these
    // already busy edge illustaspects while letting a take breathe.
    const facing = [3,5,7].includes(camera.print?.kind) ? 1 : -1;
    const crowded = camera.print && camera.print.kind !== 1 && width / height >= 1.18
      ? 1 - .75 * ease(.075,.245,u * facing) : 1;
    return ease(0, .048, safe) * crowded;
  };
}

/**
 * Append a small bounded family of motes and two counter-curves to the
 * existing instanced ink pass. Clock and straight geometry are stateless.
 */
export function writeLyricInk(write, plan, time, beat, rgb, stage, mask = null) {
  const {camera, width, height, low = false} = stage;
  if (!plan || !camera || !(width > 0 && height > 0)) return;
  const age = time - plan.start;
  const fade = ease(-.02,.23,age) * (1 - ease(-.22,.05,time - plan.end));
  if (fade < .01) return;
  const [r,g,b] = rgb;
  const emPx = height / camera.viewH;
  const compact = width < 640 || emPx < 32;
  mask ??= inkAperture(stage);
  const bloom = (x,y,major,minor,rot,spot,alpha) => {
    const safe = mask(x,y, major * 1.15);
    if (safe * alpha < .02) return;
    write(x,y,major,minor,rot,LYRIC_INK_DROP,0,0,spot ? 0 : .94,.48,spot ? .94 : 0,-100,r,g,b,safe * alpha);
  };
  const maxSize = compact ? 3.8 : plan.quiet ? 5.2 : 8.8;
  const orbitCount = compact ? 4 : 6;
  for (let i = 0; i < Math.min(orbitCount, plan.drift.length); i++) {
    const d = plan.drift[i];
    const a = d.phase + age * d.speed;
    const drift = d.along + .28 * Math.cos(a) + .07 * Math.sin(a * 1.7);
    const lift = d.edge + d.side * (d.distance + .10 * Math.sin(a));
    const x = d.lateral ? lift : drift, y = d.lateral ? drift : lift;
    const radius = clamp(d.radius * emPx * (1 + .15 * Math.cos(a + .5) + .10 * beat), 1.8, maxSize) / emPx;
    const rad = Math.min(radius, Math.abs(lift - d.edge) * .74);
    bloom(x,y,rad,rad*(.84+.12*Math.sin(a)),a+.38,d.spot,.78*fade);
  }

  // Sample at most the most recent chord. Its two lobes separate on a
  // curved path, staying in the free margin even on rotated layouts.
  if (!low && !compact) {
    for (let i = plan.onsets.length - 1; i >= 0; i--) {
      const hit = plan.onsets[i], age = time - hit.start;
      if (age < 0) continue;
      if (age >= .78) break;
      const u = 1 - Math.exp(-age * 3.7);
      const angle = 2.6 * u;
      const a = fade * ease(0,.075,age) * (1 - ease(.29,.78,age));
      for (const d of [-1,1]) {
        const r = Math.min(7.5 / emPx, hit.reach * .17) * (1 - .55 * u);
        const x = hit.x + d * hit.reach * Math.sin(angle);
        const y = hit.edge + hit.side * (.07 + hit.reach * (.60 - .60 * Math.cos(angle)));
        bloom(x, y, r, r * .69, angle * d * hit.side, d > 0, a);
      }
      break;
    }
  }
  for (const trace of plan.traces) {
    const dt = time - trace.start;
    if (dt <= 0 || dt >= trace.life) continue;
    const alpha = fade * ease(0,.11,dt) * (1 - ease(trace.life*.58,trace.life,dt));
    const paths = compact ? 1 : 2;
    const steps = compact || low ? 6 : 10;
    // The chord separates into two asymmetrical streams with round,
    // dense heads and tapering tails. The second one barely grazes paper.
    for (let stream = 0; stream < paths; stream++) {
      const sign = trace.sign * (stream ? -1 : 1);
      const span = trace.length * (stream ? .67 : 1);
      const tip = 1 - Math.exp(-dt * (stream ? 2.3 : 1.77));
      const from = Math.max(0, tip - (stream ? .47 : .57));
      let prevX = 0, prevY = 0;
      for (let j = 0; j <= steps; j++) {
        const f = j / steps;
        const u = from + (tip - from) * f;
        const theta = u * (stream ? 3.95 : 3.25);
        const x = trace.x + sign * span * (.18 * u + .48 * Math.sin(theta));
        const y = trace.edge + trace.side * (.16 + trace.bend * (1 - Math.cos(theta)) + .17 * u);
        if (j) {
          const dx = x - prevX, dy = y - prevY;
          const cx = (x + prevX) * .5, cy = (y + prevY) * .5;
          const length = Math.hypot(dx,dy);
          const stroke = (.46 + f * (compact ? .24 : .46)) / emPx;
          const opacity = mask(cx,cy,length*.60) * alpha * (.52 + f * .42);
          if (length > .005 && opacity > .04) {
            write(cx,cy,length*.56,stroke,Math.atan2(dy,dx),2,0,0,
              stream ? .96 : 0,.55,stream ? 0 : 1.04,-100,r,g,b,opacity);
          }
        }
        if (j === steps) {
          const radius = (compact ? 2.4 : stream ? 4.2 : 5.8) *
            (.82 + .18*Math.sin(Math.PI*Math.min(1,dt/.43))) / emPx;
          const turn = Math.atan2(y-prevY,x-prevX);
          bloom(x,y,radius,radius*.76,turn,!stream,alpha*.92);
        }
        prevX=x; prevY=y;
      }
    }
  }
}
