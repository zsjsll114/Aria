/*
 * A reel is scored once, never chosen in response to the current syllable.
 * Type, physical sheet and edit are separate: a push can open on a woodcut
 * and land on the same type without another cast of the layout dice.
 */

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const ease = t => t * t * (3 - 2 * t);

// Values 1–4 identify masks in the existing GL developing pass; the sign
// mirrors a side composition, never the lyric itself.
const MASK = { iris: 1, rail: 2, fan: 3, loupe: 4 };
const WIDE = ['wide', 'crane', 'track', 'pushin', 'pullback'];
const SPREAD = ['wide', 'track', 'crane'];
const CUTAWAY = ['iris', 'rail', 'fan', 'close', 'dutch'];
const HOLD = ['wide', 'track', 'iris', 'pullback', 'fan'];
const INSERT = ['close', 'track', 'rail', 'dutch', 'iris', 'fan', 'pullback', 'crane'];
const LEAD = { rise: 'crane', fall: 'crane', gather: 'pushin', expand: 'pullback', still: 'wide' };

// A cut back to the previous setup is particularly noticeable on short
// syllables. Pick a compatible setup outside the last two *actual* shots.
function deal(pool, seed, recent, preferred) {
  if (preferred && !recent.includes(preferred)) return preferred;
  const start = Math.abs(seed) % pool.length;
  for (let i = 0; i < pool.length; i++) {
    const kind = pool[(start + i) % pool.length];
    if (!recent.includes(kind)) return kind;
  }
  return pool[start];
}

export function scoreShotReel(cues, rate) {
  const calm = rate === 'calm';
  const recent = [];
  let lastLoupe = -Infinity;
  let loupeNumber = 0;
  let printRun = 0;
  let sharedTake = 'wide';
  for (const cue of cues) {
    if (cue.lineIndex < 0) {
      recent.length = 0;
      printRun = 0;
      continue;
    }
    // The turn itself is invisible. Carry the last actual setup of the
    // first line through the handoff, including after a seek to line two.
    if (cue.spread) {
      if (cue.spread.number === cue.cueIndex) {
        for (const shot of cue.shots) {
          const opening = cue.spread.pickup && shot === cue.shots[0];
          sharedTake = opening ? deal(['far', ...SPREAD], shot.seed, recent, 'far')
            : deal(SPREAD, shot.seed, recent, 'wide');
          shot.kind = sharedTake;
          recent.push(sharedTake);
          if (recent.length > 2) recent.shift();
        }
        printRun = cue.print ? printRun + 1 : 0;
      } else cue.shots[0].kind = sharedTake;
      continue;
    }
    if (cue.edition === 'score') {
      cue.shots[0].kind = 'legato';
      cue.shots[0].side = cue.seed % 2 ? -1 : 1;
      printRun = 0;
      recent.length = 0;
      continue;
    }
    const { motion, pairSlot, chorusRun } = cue;
    const words = cue.layout.words;
    printRun = cue.print ? printRun + 1 : 0;
    let usedLoupe = false;
    for (const [i, shot] of cue.shots.entries()) {
      const anchor = words[shot.wordIdx];
      const enoughRoom = shot.end - shot.start >= (rate === 'intense' ? .66 : .82);
      const featured = anchor?.isEmotion || (cue.isChorus && i === 1 && chorusRun % 2 === 1);
      const loneCut = i > 0 && shot.wordIdx === words.length - 1 && shot.end - shot.start < 1.12;
      const canFocus = !calm && !usedLoupe && !loneCut && featured && enoughRoom &&
        shot.start - lastLoupe >= 2 && !recent.includes('macro');
      const seed = shot.seed;
      // Answer a parallel phrase from across the frame. Otherwise let the
      // direction of the line choose elevation, and the song seed choose side.
      shot.side = pairSlot >= 0 ? (pairSlot ? -1 : 1) : (seed % 2 ? -1 : 1);
      shot.rise = motion === 'fall' ? -1 : motion === 'rise' ? 1 : shot.side;
      if (canFocus) {
        shot.kind = 'macro';
        shot.loupe = loupeNumber % 3;
        shot.side = loupeNumber % 2 ? -1 : 1;
        loupeNumber++;
        lastLoupe = shot.end;
        usedLoupe = true;
      } else {
        const framed = i === 0 && cue.print && printRun < 3;
        const quiet = calm || motion === 'still' || cue.edition === 'quiet';
        const lead = cue.isChorus && chorusRun === 1 ? 'pushin' : LEAD[motion];
        const pool = i ? INSERT : framed ? WIDE : quiet ? HOLD : CUTAWAY;
        const release = i > 0 && i === cue.shots.length - 1 && shot.end - shot.start > 1.05;
        const preferred = release && (motion === 'expand' || (cue.shots.length > 2 && seed % 3 === 0))
          ? 'pullback' : !i && pool.includes(lead) ? lead : null;
        shot.kind = deal(pool, seed, recent, preferred);
        if (!i && !framed) printRun = 0;
      }
      recent.push(shot.kind);
      if (recent.length > 2) recent.shift();
      /* 明确利落的硬切张力：dutch 硬切采用果断 5.2° 先锋斜切，其余镜位严守 0° 水平秩序 */
      shot.roll = shot.kind === 'dutch' ? shot.side * (.082 + .008 * (seed % 3)) : 0;
    }
  }
}

// Only the insert follows the sung character. The main negative never
// re-centres as the next word starts, even when its width changes.
function detailLens(cue, shot, time, aspect, height, center, gutter) {
  const words = cue.layout.words;
  let first = cue.layout.glyphOffset || 0;
  let wi = 0;
  while (wi + 1 < words.length && words[wi + 1].start <= time) {
    first += words[wi++].glyphs.length;
  }
  const word = words[wi];
  if (!word) return null;
  if (word.isCjk) {
    for (let j = 1; j < word.glyphs.length && word.glyphs[j].start <= time; j++) first++;
  }
  const glyph = cue.layout.glyphs[first];
  const ratio = shot.loupe === 1 ? .614 : shot.loupe === 2 ? .69 : .655;
  const count = word.isCjk ? 1 : word.glyphs.length;
  const w = word.isCjk ? glyph.scale : word.w;
  const h = word.isCjk ? glyph.scale : word.h;
  const paneWidth = aspect * Math.max(.14, 1 - ratio - gutter * 1.65);
  // The circular insert must contain the word's diagonal even on 21:9.
  const viewH = shot.loupe === 1
    ? Math.hypot(w, h) / (.76 * Math.min(height, paneWidth))
    : Math.max(h * 1.38 / height, w * 1.31 / paneWidth);
  return {
    ratio, first, count, left: shot.side < 0,
    x: word.isCjk ? glyph.x : word.cx,
    y: (word.isCjk ? glyph.y : word.cy) - (center - .5) * viewH,
    viewH,
  };
}

// The camera is specified in screen space, within the *usable* aperture.
// One inverse transform maps it into paper coordinates, including the roll.
// Width and height are always fit against the whole phrase, not its anchor.
export function evaluateFocalCutCamera(cue, timeSec, aspect, beatKick = 0, camGain = 1, settings = {}, stage = {}) {
  const shots = cue.shots || [];
  let shot = shots[0];
  for (const s of shots) if (timeSec >= s.start) shot = s;
  if (!shot) return { x: 0, y: 0, viewH: 6.2, roll: 0, invert: false, halftoneAngle: .52, flood: 0, shotAge: 1, shot: null };

  const b = cue.layout.bounds;
  const ratio = clamp(aspect || 1.777, .2, 3.6);
  const top = clamp(stage.top || 0, 0, .26);
  const bottom = clamp(stage.bottom || 0, 0, .50);
  const height = 1 - top - bottom;
  const center = .5 + (bottom - top) * .5;
  const interlude = cue.lineIndex < 0;
  const calm = settings.focalcutCutRate === 'calm';
  const still = Boolean(settings.reducedMotion);
  const travel = still ? 0 : clamp(camGain, .2, 1.4) * (calm ? .34 : 1);
  const kind = shot.kind;
  const pan = cue.spread;
  const shotAge = Math.max(0, timeSec - shot.start);
  const start = pan ? cue.spread.start : shot.start;
  const end = pan ? cue.spread.end : shot.end;
  const phase = ease(clamp((timeSec - start) / Math.max(.4, end - start), 0, 1));
  const progress = still ? .5 : phase;
  const axis = (progress - .5) * travel;
  const side = shot.side || 1;

  // Decide how much decoration the whole setup can afford. This does not
  // depend on the current word, zoom, beat or progress through the shot.
  const gutter = clamp(stage.side || 0, 0, .22);
  const sizePx = stage.width || Infinity;
  const available = Math.min(.9, 1 - 2 * gutter);
  const column = sizePx * available / b.w;
  const row = sizePx * height / (ratio * b.h);
  const compact = !interlude && (Math.min(column, row) < 40 ||
    (kind === 'fan' && (ratio < 1 || column < 63)));
  const split = !compact && kind === 'macro' && ratio >= 1.18 &&
    sizePx >= 680 && settings.focalcutSplitLens !== false
    ? detailLens(cue, shot, timeSec, ratio, height, center, gutter) : null;
  const mask = compact ? 0 : split ? (shot.loupe === 1 ? MASK.loupe : 0) : MASK[kind] || 0;
  // Keep a print plate continuously mounted across contiguous plate-compatible shots
  // (including rail / iris / dutch cuts) so graphic plates never disappear mid-line or inside film gates.
  const PLATE_COMPAT = ['wide', 'far', 'crane', 'track', 'pushin', 'pullback', 'rail', 'iris', 'dutch'];
  const shotIdx = shots.indexOf(shot);
  const contiguousPlate = PLATE_COMPAT.includes(kind) && shotIdx >= 0 &&
    shots.slice(0, shotIdx + 1).every(s => PLATE_COMPAT.includes(s.kind));
  const lensFallback = kind === 'macro' && !split &&
    (shot === shots[0] || (shot === shots[1] && PLATE_COMPAT.includes(shots[0].kind)));
  const sidePlate = ratio >= 1.18 && cue.print?.kind !== 1;
  const plateEm = Math.min(column * (sidePlate ? .50 : .84), row * (sidePlate ? .76 : .46));
  const print = (contiguousPlate || lensFallback) && plateEm >= 30 ? cue.print : null;

  // Reserve enough pixels for unsung halftone strokes. A narrow screen
  // keeps the reading size across both setups instead of shrinking twice.
  const distant = kind === 'far' && !compact && !still && sizePx >= 680 &&
    Math.min(column * (print && sidePlate ? .34 : .46), row * .34) >= 32;
  let dx = 0, dy = 0;
  let fillW = .70, fillH = .68;
  let roll = shot.roll * (still ? 0 : camGain);
  let zoom = 1;
  let minH = 3.85;

  if (interlude) {
    fillW = .87;
    fillH = .94;
    minH = 5.8;
    roll *= mask ? 0 : .55;
    zoom = kind === 'pullback' ? .88 - axis * .16 : .98;
    dx = mask ? 0 : shot.offsetX * .023;
    if (mask && cue.showTitle) {
      fillW = kind === 'iris' ? .68 : .84;
      fillH = .99;
    }
  } else if (distant) {
    // Let the entire printed sheet breathe before a cut into the words.
    fillW = .46;
    fillH = .44;
    minH = 6.8;
    dx = side * (.089 + .026 * axis);
    dy = -.036 * axis;
    roll = 0;
  } else if (pan) {
    const { turn } = cue.spread;
    const t = clamp((timeSec - turn) / clamp(Math.min(turn - start, end - turn), 1.2, 2) + .5, 0, 1);
    const slide = (ease(t) - .5) * travel;
    dx = cue.spread.staccato ? -.08 * axis : (kind === 'track' ? -.115 : -.038) * slide;
    dy = cue.spread.staccato ? 0 : (kind === 'crane' ? .165 : .105) * slide;
    roll = 0;
    fillW = .71;
    fillH = .69;
    minH = cue.spread.staccato ? 3.8 : 5.8;
    if (pan.pickup && !compact && !still) {
      fillW = .81;
      fillH = .77;
      minH = 4.25;
    }
  } else if (kind === 'legato') {
    // The score is a held note. Track a fraction of a column along its
    // time rule rather than cutting between its syllables.
    dx = -side * .078 * axis;
    dy = .018;
    roll = 0;
    zoom = .98 + .052 * axis;
    fillW = .76;
    fillH = .76;
    minH = 4.1;
  } else if (compact) {
    // A readable full-width tracking shot beats a half-width fan with
    // 10px lettering. Keep the clock and ink, not an empty second pane.
    dx = side * .032 * axis;
    dy = .05 * axis;
    fillW = .86;
    fillH = .82;
    roll *= .20;
    minH = 3.1;
  } else if (kind === 'iris') {
    fillW = .58;
    fillH = .56;
    zoom = .96 + .065 * axis;
  } else if (kind === 'rail') {
    fillW = .78;
    fillH = .50;
    dx = -.030 * axis;
  } else if (kind === 'fan') {
    fillW = .45;
    fillH = .68;
    dx = -side * (.172 + .020 * axis);
    minH = 3.55;
  } else if (kind === 'track') {
    dx = side * .062 * axis;
    fillW = .64;
    fillH = .74;
  } else if (kind === 'crane') {
    dy = (shot.rise || 1) * .077 * axis;
    fillH = .62;
    fillW = .74;
  } else if (kind === 'dutch') {
    roll *= 1 - .25 * axis;
    fillW = .74;
    fillH = .76;
  } else if (kind === 'close' || kind === 'macro') {
    fillW = split ? .72 : .78;
    fillH = .76;
    minH = 3.15;
  } else if (kind === 'pushin' || kind === 'pullback') {
    // Most of the change of scale happens at the sung cut. Keep only
    // a few percent of travel inside a take, even on long held notes.
    zoom = (kind === 'pushin' ? 1.035 : .80) + (kind === 'pushin' ? 1 : -1) * axis * .067;
    fillW = .76;
    fillH = .74;
    minH = 3.35;
  } else {
    dx = shot.offsetX * .042;
    dy = shot.offsetY * .050;
    minH = 4.55;
  }

  if (print) {
    // Place the graphic plate to the side, or below the words on a narrow/horizon stage.
    // Inside an iris or 35mm rail gate, keep safe aperture clearance so text never crowds blades or perforations.
    const onSide = sidePlate;
    const facing = [3, 5, 7].includes(print.kind) ? -1 : 1;
    if (kind === 'iris') {
      dx = onSide ? facing * .11 : 0;
      dy = onSide ? 0 : .08;
      fillW = onSide ? .44 : .56;
      fillH = onSide ? .52 : .42;
    } else if (kind === 'rail') {
      dx = onSide ? facing * .165 + dx * .12 : dx * .40;
      dy = onSide ? 0 : .09;
      fillW = onSide ? .48 : .74;
      fillH = onSide ? .48 : .38;
    } else {
      dx = onSide ? facing * .175 + dx * .12 : dx * .43;
      dy = onSide ? dy * .48 : .14 + dy * .08;
      fillW = distant ? (onSide ? .34 : .51) : (onSide ? .48 : .78);
      fillH = distant ? (onSide ? .51 : .34) : (onSide ? .74 : .45);
    }
  }
  const cos = Math.cos(roll), sin = Math.sin(roll);
  const activeAspect = ratio * (split?.ratio || 1);
  const width = Math.abs(cos) * b.w + Math.abs(sin) * b.h;
  const tall = Math.abs(cos) * b.h + Math.abs(sin) * b.w;
  const size = interlude ? 1 : clamp(Number(settings.fontSize) || 1, .6, 1.8);
  const breath = settings.focalcutRackFocus === false || pan || still || kind === 'legato' ? 0 :
    (.018 * clamp(beatKick, 0, 1) - .036 * Math.exp(-shotAge * 7)) * travel;
  const desired = Math.max(minH, width / (activeAspect * fillW), tall / (height * fillH)) /
    (size * (zoom + breath));
  // Keep a margin against registration marks, the detail seam, caption,
  // toolbar and relief art even at maximum font and camera tension.
  const readableW = Math.min(.9, 1 - 2 * gutter / (split?.ratio || 1));
  const safeW = Math.max(.2, Math.min(readableW - 2 * Math.abs(dx), mask || print ? fillW * 1.06 : .9));
  const safeH = Math.min(.94 - 2 * Math.abs(dy), mask || print ? fillH * 1.1 : .94);
  const viewH = Math.max(desired, width / (activeAspect * safeW), tall / (height * safeH));
  const tx = dx * activeAspect, ty = center - .5 + dy * height;
  const x = b.cx - (tx * cos - ty * sin) * viewH;
  const y = b.cy - (ty * cos + tx * sin) * viewH;

  const age = timeSec - cue.visibleStart;
  const flood = !calm && !still && cue.transition === 'flood' && age >= 0 && age < .46 ? 1 - age / .46 : 0;
  const autoInvert = (settings.focalcutPolarity || 'auto') === 'auto'
    ? (interlude && !cue.showTitle ? Boolean(shot.invert) : !cue.isChorus)
    : false;
  return {
    x, y, viewH, print, roll, split, compact,
    invert: autoInvert,
    halftoneAngle: shot.halftoneAngle, flood, shotAge, shot,
    mask: mask * side, progress: .5 + (progress - .5) * Math.min(1, travel), center, height,
  };
}
