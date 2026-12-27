import { linebreakClamp } from './linebreakTimeline.js';
import { buildWordColorRanges } from './wordColoring.js';

const serif = '"Noto Serif SC", "Noto Serif CJK SC", STSong, SimSun, Georgia, serif';
const latin = 'Georgia, Cambria, serif';
const cjk = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/u;
const rtl = /[\u0590-\u08ff\ufb1d-\ufefc]/u;
const startsClosing = /^[、。，！？：；）〕】〉》」』〗…％!?.,;:%)\]]/u;
const endsOpening = /(?:[（〔【〈《「『〖(]|\[)$/u;
const strongBreak = /[、。，！？；：,.!?;:]/u;
const cluster = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const zh = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh-CN', { granularity: 'word' }) : null;
const words = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;

function partEnds(text, segmenter) {
  const result = [];
  if (segmenter) {
    for (const s of segmenter.segment(text)) result.push(s.index + s.segment.length);
  } else {
    let end = 0;
    const units = text.match(/[\u3400-\u9fff]|\s+|[^\u3400-\u9fff\s]+/gu) || [];
    for (const s of units) { end += s.length; result.push(end); }
  }
  return result;
}

function rowFrom(text, start, end, measure) {
  const piece = text.slice(start, end);
  const trim = piece.trim();
  const left = piece.search(/\S/u);
  return left < 0 ? null : { text: trim, at: start + left, to: start + left + trim.length, width: measure(trim) };
}

function canBreak(text, at) {
  return !endsOpening.test(text.slice(0, at).trimEnd()) &&
    !startsClosing.test(text.slice(at).trimStart());
}

/** Wrap shaped runs using semantic segmentation first, with grapheme fallback only for an overlong token. */
export function wrapLinebreak(text, maxWidth, measure) {
  const result = [];
  const segments = text.matchAll(/[^\n\r]+/gu);
  for (const match of segments) {
    const source = match[0], start = match.index;
    let at = 0;
    const ends = partEnds(source, cjk.test(source) ? zh : words);
    for (let n = 0; at < source.length && n <= source.length; n++) {
      const fits = [];
      const trailing = source.slice(at).trimEnd();
      if (measure(trailing) <= maxWidth) {
        const row = rowFrom(text, start + at, start + at + trailing.length, measure);
        if (row) result.push(row);
        break;
      }
      for (const cut of ends) {
        if (cut <= at) continue;
        const line = source.slice(at, cut).trim();
        if (measure(line) > maxWidth) break;
        if (line && canBreak(source, cut)) fits.push({ cut, line });
      }
      let end = fits.at(-1)?.cut ?? at;
      const phrase = fits.findLast(f => strongBreak.test(f.line.at(-1) || '') && measure(f.line) >= maxWidth * .61);
      if (phrase) end = phrase.cut;
      else if (end > at && measure(source.slice(end).trim()) < maxWidth * .6) {
        // Balance the last pair on a word boundary instead of leaving a short
        // tail. Keep offsets into the original string for syllable timing.
        let best = Infinity;
        for (const { cut, line } of fits) {
          const tail = measure(source.slice(cut).trim());
          if (tail > maxWidth) continue;
          const cost = Math.abs(measure(line) - tail * 1.08);
          if (cost < best) { best = cost; end = cut; }
        }
      }
      if (end <= at) {
        const rest = source.slice(at);
        const breaks = cluster ? partEnds(rest, cluster) :
          [...rest].reduce((cuts, unit) => (cuts.push((cuts.at(-1) || 0) + unit.length), cuts), []);
        for (const stop of breaks) {
          if (measure(rest.slice(0, stop).trim()) > maxWidth) break;
          if (canBreak(source, at + stop)) end = at + stop;
        }
        // A punctuation pair wider than the entire column must still stay together.
        if (end <= at) end = at + (breaks.find(stop => canBreak(source, at + stop)) || rest.length);
      }
      const row = rowFrom(text, start + at, start + end, measure);
      if (row) result.push(row);
      at = end;
    }
  }
  return result;
}

export function splitLinebreakPhrase(text, measure) {
  if (text.includes('\n')) return 0;
  const unicode = cjk.test(text);
  const semantic = partEnds(text, unicode ? zh : words);
  const count = text.match(/[\p{L}\p{N}]/gu)?.length || 0;
  if (count < (unicode ? 6 : 11) || semantic.length < (unicode ? 3 : 4)) return 0;
  const full = Math.max(1, measure(text));
  let score = -Infinity, best = 0;
  for (const at of semantic) {
    const left = text.slice(0, at).trim(), right = text.slice(at).trim();
    if (!left || !right || !canBreak(text, at)) continue;
    const frac = measure(left) / full;
    if (frac < .24 || frac > .73) continue;
    // Keep a verb with its aspect marker or complement. Word segmentation
    // can otherwise leave 着 or 过 stranded at the beginning of the next row.
    const weak = unicode && (/^[着了的得吗吧呢啊]/u.test(right) || /[把被将和与向从让的]$/u.test(left) ||
      (frac <= .5 && right.startsWith('过')));
    const rank = -Math.abs(frac - .46) + (strongBreak.test(left.at(-1) || '') ? .29 : 0) - (weak ? .19 : 0);
    if (rank > score) { score = rank; best = at; }
  }
  return best;
}

export function setLinebreakType(ctx, style) {
  ctx.font = (style.italic ? 'italic ' : '') + style.weight + ' ' + style.size + 'px ' + style.family;
  ctx.direction = style.dir;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

// Compose with a right anchor for RTL, but preserve complete native-shaped runs.
function prepareRows(ctx, text, offset, stanza, style, cue, band) {
  setLinebreakType(ctx, style);
  const measure = value => ctx.measureText(value).width;
  return wrapLinebreak(text, stanza.width, measure).map(row => {
    const mt = ctx.measureText(row.text);
    const ascent = Math.max(style.size * .67, mt.actualBoundingBoxAscent || 0);
    const descent = Math.max(style.size * .08, mt.actualBoundingBoxDescent || 0);
    const x = stanza.align === 'center' ? stanza.left + (stanza.width - row.width) / 2 :
      (stanza.align === 'end') !== (style.dir === 'rtl') ? stanza.right - row.width : stanza.left;
    return { ...row, at: row.at + offset, to: row.to + offset, band, style, x, y: 0,
      ascent, descent, windows: cue?.words || [], dir: style.dir };
  });
}

function tokenizeRowEmotions(ctx, row, emoRanges) {
  const spans = [];
  if (!emoRanges || !emoRanges.length) return spans;
  if (row.band === 'memory' || row.band === 'echo' || row.band === 'gloss') return spans;
  if (row.dir === 'rtl' && /[A-Za-z\u00c0-\u024f0-9]/u.test(row.text)) return spans;
  setLinebreakType(ctx, row.style);
  for (const r of emoRanges) {
    const a = Math.max(r.startOffset, row.at);
    const b = Math.min(r.endOffset, row.to);
    if (b <= a) continue;
    const first = ctx.measureText(row.text.slice(0, a - row.at)).width;
    const last = ctx.measureText(row.text.slice(0, b - row.at)).width;
    if (last <= first) continue;
    const right = row.x + row.width;
    const x0 = row.dir === 'rtl' ? right - last : row.x + first;
    const x1 = row.dir === 'rtl' ? right - first : row.x + last;
    let start = Infinity, end = -Infinity;
    for (const word of row.windows) {
      const wa = Math.max(word.at, a), wb = Math.min(word.to, b);
      if (wb <= wa) continue;
      const span = Math.max(1, word.to - word.at);
      const dur = word.end - word.start;
      start = Math.min(start, word.start + dur * (wa - word.at) / span);
      end = Math.max(end, word.start + dur * (wb - word.at) / span);
    }
    spans.push({
      x0, x1, at: a, to: b, color: r.color,
      start: Number.isFinite(start) ? start : null,
      end: Number.isFinite(end) ? end : null,
    });
  }
  return spans;
}

function tokenizeRowInk(ctx, row) {
  const win = [];
  // Mixed-direction runs are drawn correctly, but a Canvas prefix width cannot
  // locate a mixed bidirectional token. Keep the whole line ink in that case.
  if (row.dir === 'rtl' && /[A-Za-z\u00c0-\u024f0-9]/u.test(row.text)) return win;
  setLinebreakType(ctx, row.style);
  for (const word of row.windows) {
    const a = Math.max(word.at, row.at), b = Math.min(word.to, row.to);
    if (b <= a) continue;
    const first = ctx.measureText(row.text.slice(0, a - row.at)).width;
    const last = ctx.measureText(row.text.slice(0, b - row.at)).width;
    if (last <= first) continue;
    const span = word.to - word.at;
    const dur = word.end - word.start;
    const right = row.x + row.width;
    const x0 = row.dir === 'rtl' ? right - last : row.x + first;
    const x1 = row.dir === 'rtl' ? right - first : row.x + last;
    win.push({ x0, x1, start: word.start + dur * (a - word.at) / span,
      end: word.start + dur * (b - word.at) / span });
  }
  return win;
}

// Plan art in left-to-right coordinates. Only the drawing is mirrored for RTL,
// native text shaping and the lyric timing windows stay in reading order.
export function linebreakComposition(frame, isRtl = false, shot = 'flight') {
  const { width, height, top, bottom, left, right } = frame;
  const w = right - left, h = bottom - top;
  const stacked = h > w * .91;
  const scene = { width, height, shot, isRtl, stacked, left, right, top, bottom,
    align: 'start', x: width / 2, y: height / 2, span: w };
  if (['flight','crane','postcard','porthole','pinwheel','balloon','fox'].includes(shot)) {
    const onLeft = ['crane','pinwheel','porthole'].includes(shot);
    const round = shot === 'porthole' || shot === 'pinwheel';
    const span = stacked ? Math.min(w * .62, h * .36) : Math.min(w * .33, h * .71);
    scene.span = span;
    scene.x = stacked ? (onLeft ? width * .5 : Math.min(width * .63, width - span * .6)) :
      onLeft ? left + span * .41 : right - span * .41;
    scene.y = stacked ? top + span * .54 : top + h * (shot === 'postcard' ? .38 : shot === 'fox' ? .58 : round ? .5 : .415);
    if (stacked) scene.top += span * (round || shot === 'balloon' || shot === 'fox' ? 1.15 : .99);
    else if (onLeft) scene.left += span * 1.04;
    else scene.right -= span * 1.04;
    if (shot === 'flight' || shot === 'balloon' || shot === 'pinwheel') scene.bottom = Math.min(bottom, height * (stacked ? .82 : .77));
    if (shot === 'crane' || shot === 'fox') scene.align = 'center';
    if (shot === 'pinwheel') scene.align = 'end';
  } else if (shot === 'record') {
    scene.span = stacked ? Math.min(width * 1.08, h * .92) : Math.min(width * .7, height * 1.22);
    scene.x = stacked ? width * .56 : width * .965;
    scene.y = stacked ? top - scene.span * .09 : height * .51;
    if (stacked) scene.top += scene.span * .48;
    else scene.right = Math.min(right, scene.x - scene.span * .56);
  } else if (shot === 'harbour') {
    scene.align = 'end';
    scene.span = stacked ? Math.min(w * .8, h * .42) : Math.min(w * .36, h * .74);
    scene.x = stacked ? width * .47 : left + scene.span * .4;
    scene.y = stacked ? bottom - scene.span * .16 : top + h * .81;
    if (stacked) scene.bottom = scene.y - scene.span * .89;
    else {
      scene.left += scene.span * 1.06;
      scene.bottom = scene.y - scene.span * .16;
    }
  } else if (['roofs','train','snow','planet'].includes(shot)) {
    const rail = shot === 'train';
    scene.align = rail || shot === 'snow' ? 'start' : 'center';
    scene.y = Math.max(height * .72, Math.min(bottom - 4, height * .76));
    scene.bottom = Math.min(bottom, rail ? scene.y * .77 : height * .605);
    if (rail && !stacked) scene.right -= w * .20;
  } else if (shot === 'lanterns') {
    scene.align = 'center';
    scene.top = Math.max(top, height * .375);
  } else if (['fan','bamboo','koi','theatre'].includes(shot)) {
    scene.align = 'center';
    // Reserve the full sweep of the pleats, even at the widest opening.
    const pad = stacked ? (shot === 'bamboo' || shot === 'theatre' ? w * .04 : 0) : w * .11;
    scene.left += pad;
    scene.right -= pad;
    if (stacked && (shot === 'koi' || shot === 'fan')) {
      scene.top = Math.max(top, height * .26);
      scene.bottom = Math.min(bottom, height * .74);
    }
  }
  if (isRtl) [scene.left, scene.right] = [width - scene.right, width - scene.left];
  return scene;
}

export function layoutLinebreak(ctx, cue, prior, kind, frame, options = {}) {
  const isRtl = rtl.test(cue.text);
  const scene = linebreakComposition(frame, isRtl, cue.shot);
  const { width, height, left, right, top, bottom, stacked } = scene;
  const safeWidth = right - left;
  const safeHeight = bottom - top;
  const multiplier = linebreakClamp(Number(options.fontSize) || 1, .65, 1.5);
  const body = options.fontFamily || (cjk.test(cue.text) || isRtl ? serif : latin);
  const rtlDir = isRtl ? 'rtl' : 'ltr';
  const press = kind === 'press', echo = kind === 'echo';
  const target = echo ? Math.min(52, safeWidth * .1, safeHeight * .23) :
    Math.min(press ? 156 : 128, safeWidth * (press ? .17 : .143), safeHeight * .316,
      width * (stacked ? .114 : press ? .094 : .075));
  const rail = { left, right, width: safeWidth, align: scene.align };
  const indent = safeWidth * (scene.align !== 'start' ? 0 : stacked ? .08 : .10);
  const lower = { ...rail, left: isRtl ? left : left + indent, right: isRtl ? right - indent : right,
    width: safeWidth - indent };
  const makeStyle = (size, weight, dir = rtlDir, family = body, italic = false) => ({
    size, weight, dir, family, italic,
  });
  const weight = press ? 700 : 600;
  const upperScale = scene.shot === 'fan' ? .80 : scene.shot === 'postcard' ? 1 : press ? .88 : .95;
  setLinebreakType(ctx, makeStyle(target * multiplier, weight));
  const measure = value => ctx.measureText(value).width;
  const forcedBreak = cue.text.indexOf('\n');
  const boundary = echo ? 0 : forcedBreak > 0 ? forcedBreak : splitLinebreakPhrase(cue.text, measure);
  let preferred = target * multiplier;
  // Fit normal phrases to two intact lines before allowing extra wraps. Avoid
  // shrinking a very long verse to unreadable type just to force two lines.
  if (boundary > 0) {
    const phrases = cue.text.slice(boundary).trim().split('\n');
    const longest = phrases.reduce((max, part) => Math.max(max, measure(part)), 0);
    const fit = Math.min(safeWidth / (measure(cue.text.slice(0, boundary).trim()) * upperScale),
      lower.width / longest);
    preferred *= linebreakClamp(fit * .993, .58, 1);
  }
  const previous = prior && prior.shot === cue.shot && prior.text !== cue.text &&
    !echo && !boundary && prior.text.length <= 70 ? prior : null;
  const notes = echo ? [] : [
    options.showTranslation !== false ? cue.translation : '',
    options.showRomaji === true ? cue.romaji : '',
  ].filter(Boolean);
  let rows, lead, captions, block, all, overflow;
  for (let attempt = 0; attempt < 20; attempt++) {
    const size = Math.max(12, preferred * .89 ** attempt);
    if (boundary > 0) {
      rows = [
        ...prepareRows(ctx, cue.text.slice(0, boundary), 0, rail, makeStyle(Math.max(12, size * upperScale), 600), cue, 'upper'),
        ...prepareRows(ctx, cue.text.slice(boundary), boundary, lower, makeStyle(size, weight), cue, 'lower'),
      ];
    } else {
      rows = prepareRows(ctx, cue.text, 0, rail, makeStyle(size, echo ? 500 : weight), cue, echo ? 'echo' : 'lower');
    }
    lead = previous ? prepareRows(ctx, previous.text, 0, rail,
      makeStyle(Math.max(12, size * .38), 400, rtl.test(previous.text) ? 'rtl' : 'ltr'),
      null, 'memory') : [];
    if (lead.length > 1 || rows.length > 1) lead = [];
    captions = notes.flatMap(note => {
      const dir = rtl.test(note) ? 'rtl' : 'ltr';
      const translatedCjk = cjk.test(note);
      const style = makeStyle(linebreakClamp(size * .265, Math.min(18, Math.max(12, safeWidth * .033)), 30), 400, dir,
        translatedCjk || dir === 'rtl' ? serif : latin, !translatedCjk && dir !== 'rtl');
      return prepareRows(ctx, note, 0, rail, style, null, 'gloss');
    });
    all = [...lead, ...rows, ...captions];
    let cursor = 0, last = '';
    for (const row of all) {
      if (last) cursor += row.style.size * (last === row.band ? .26 : row.band === 'gloss' ? 1.1 : .31);
      row.y = cursor + row.ascent;
      cursor = row.y + row.descent;
      last = row.band;
    }
    block = cursor;
    overflow = block > safeHeight + 1 || all.some(r => r.x < left - 1 || r.x + r.width > right + 1);
    if (!overflow || size <= 12) break;
  }
  const y = top + Math.max(0, (safeHeight - block) * (echo ? .62 : .5));
  const emoRanges = Array.isArray(options.emotionWords) && options.emotionWords.length
    ? buildWordColorRanges(cue.text, options.emotionWords) : [];
  for (const row of all) {
    row.y += y;
    row.ink = tokenizeRowInk(ctx, row);
    row.emotions = tokenizeRowEmotions(ctx, row, emoRanges);
  }
  return { width, height, rows, lead, captions, all, isRtl, kind, top, bottom, scene, overflow };
}
