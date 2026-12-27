import { realWordsOf } from '../../parsers/wordTiming.js';
import { saturate } from './slipstreamField.js';

export const SLIPSTREAM_SERIF = '"Cambria", "Noto Serif SC", "Songti SC", "SimSun", Georgia, serif';
const RTL = /[\u0590-\u08ff\ufb1d-\ufefc]/u;
const SHAPING = /[\u0590-\u0dff\u1780-\u17ff\u200c\u200d]/u;
const LETTER = /[\p{L}\p{M}\p{N}]/u;

export function slipstreamWords(line, text) {
  if (SHAPING.test(text)) return [];
  const spans = [];
  let cursor = 0;
  for (const word of realWordsOf(line) || []) {
    const token = String(word?.text ?? word?.word ?? '').trim();
    if (!token) continue;
    const at = text.indexOf(token, cursor);
    const start = Number(word.start ?? word.startTime ?? NaN);
    const end = Number(word.end ?? word.endTime ?? (start + Number(word.duration)));
    if (at < cursor || LETTER.test(text.slice(cursor, at)) || !Number.isFinite(start) ||
        !Number.isFinite(end) || end <= start || start < (spans.at(-1)?.start ?? 0)) return [];
    cursor = at + token.length;
    spans.push({ at, to: cursor, start, end });
  }
  return LETTER.test(text.slice(cursor)) ? [] : spans;
}

function splitParts(text, granularity) {
  if (typeof Intl.Segmenter === 'function') {
    return Array.from(new Intl.Segmenter(undefined, { granularity }).segment(text),
      item => ({ text: item.segment, at: item.index }));
  }
  let at = 0;
  return (granularity === 'word' ? text.match(/\s+|[\u2e80-\u9fff]|[^\s\u2e80-\u9fff]+/gu) || [] : [...text]).map(part => {
    const sum = at;
    at += part.length;
    return { text: part, at: sum };
  });
}

/** Native shaped runs remain whole when painted; only the line break indices and word windows are measured. */
export function wrapSlipstream(text, width, measure) {
  const rows = [];
  let buf = '';
  let cursor = 0;
  const flush = () => {
    const leading = buf.search(/\S/u);
    if (leading >= 0) {
      const text = buf.trim();
      rows.push({ text, at: cursor + leading, to: cursor + leading + text.length, width: measure(text) });
    }
    buf = '';
  };
  for (const part of splitParts(text, 'word')) {
    if (/[\r\n]/u.test(part.text)) {
      flush();
      continue;
    }
    if (measure(part.text) > width && measure(buf + part.text) > width) {
      flush();
      for (const unit of splitParts(part.text, 'grapheme')) {
        if (buf && measure(buf + unit.text) > width) flush();
        if (!buf) cursor = part.at + unit.at;
        buf += unit.text;
      }
    } else {
      if (buf && measure(buf + part.text) > width) flush();
      if (!buf) cursor = part.at;
      buf += part.text;
    }
  }
  flush();
  return rows;
}

function bareStyle(ctx, px, family, rtl) {
  ctx.font = '600 ' + px + 'px ' + family;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.direction = rtl ? 'rtl' : 'ltr';
}

export function layoutSlipstream(ctx, line, viewport, styling = {}) {
  const text = String(line?.original || line?.text || '').trim();
  const { width, height } = viewport;
  const cx = viewport.cx ?? width / 2, cy = viewport.cy ?? height * .5;
  const maxWidth = viewport.maxWidth ?? width * .8;
  const maxHeight = viewport.maxHeight ?? height * .52;
  const rtl = RTL.test(text);
  const family = styling.fontFamily || SLIPSTREAM_SERIF;
  const subs = [
    styling.showTranslation && String(line?.translation || '').trim(),
    styling.showRomaji && String(line?.romaji || '').trim(),
  ].filter((value, i, other) => value && value !== text && other.indexOf(value) === i);
  const multiplier = Math.min(1.5, Math.max(.65, Number(styling.fontSize) || 1));
  const requested = Math.max(14, Math.min(98, maxWidth * .172, maxHeight * .64) * multiplier);
  ctx.save();
  let size = requested, rows = [], notes = [], noteSize = 13, ascent = 0, descent = 0, block = 0;
  for (let attempt = 0; attempt < 12; attempt++) {
    bareStyle(ctx, size, family, rtl);
    rows = wrapSlipstream(text, maxWidth, s => ctx.measureText(s).width);
    ascent = Math.max(size * .72, ...rows.map(r => ctx.measureText(r.text).actualBoundingBoxAscent || 0));
    descent = Math.max(size * .12, ...rows.map(r => ctx.measureText(r.text).actualBoundingBoxDescent || 0));
    noteSize = Math.max(10, Math.min(24, size * .26));
    ctx.font = '450 ' + noteSize + 'px "Segoe UI", "Microsoft YaHei", sans-serif';
    notes = subs.flatMap(s => wrapSlipstream(s, maxWidth, x => ctx.measureText(x).width));
    block = (rows.length ? ascent + descent + Math.max(0, rows.length - 1) * size * 1.13 : 0) +
      (notes.length ? noteSize * 1.22 * notes.length + noteSize * .55 : 0);
    if (block <= maxHeight && (rows.length === 1 || size <= requested * .86 || text.length > 16)) break;
    if (size <= 10) break;
    size = Math.max(10, size * .867);
  }
  const available = Math.min(maxHeight, block);
  const roof = cy - available / 2;
  const firstY = roof + ascent;
  rows.forEach((row, i) => { row.y = firstY + i * size * 1.13; });
  const heroHeight = rows.at(-1)?.y + descent - roof || size;
  notes.forEach((row, i) => { row.y = roof + heroHeight + noteSize * (1.46 + i * 1.22); });
  bareStyle(ctx, size, family, rtl);
  const words = slipstreamWords(line || {}, text).flatMap(span => {
    return rows.filter(row => span.to > row.at && span.at < row.to).map(row => {
      const at = Math.max(row.at, span.at) - row.at, end = Math.min(row.to, span.to) - row.at;
      const parent = cx - row.width * .5;
      const x0 = parent + ctx.measureText(row.text.slice(0, at)).width;
      const x1 = parent + ctx.measureText(row.text.slice(0, end)).width;
      const take = span.to - span.at;
      return {
        row, x0, x1,
        start: span.start + (span.end - span.start) * (row.at + at - span.at) / take,
        end: span.start + (span.end - span.start) * (row.at + end - span.at) / take,
      };
    });
  });
  ctx.restore();
  return { text, rows, notes, noteSize, size, family, rtl, cx, cy, words, ascent, descent, middle: roof + heroHeight * .5 };
}

export function drawSlipstreamInk(ctx, layout, color) {
  if (!layout?.rows.length) return;
  ctx.save();
  bareStyle(ctx, layout.size, layout.family, layout.rtl);
  ctx.fillStyle = color;
  for (const row of layout.rows) ctx.fillText(row.text, layout.cx, row.y);
  ctx.restore();
}

export function slipstreamWordFill(word, ms, reduced) {
  if (ms < word.start) return 0;
  if (reduced || ms >= word.end) return 1;
  return saturate((ms - word.start) / (word.end - word.start));
}

export function paintSlipstreamLyrics(ctx, layout, ms, reduced) {
  if (!layout?.rows.length) return;
  // Dark optical separation, not a box around the typography.
  ctx.save();
  ctx.shadowColor = '#061715';
  ctx.shadowBlur = Math.max(1.5, layout.size * .073);
  ctx.shadowOffsetY = Math.max(1, layout.size * .037);
  drawSlipstreamInk(ctx, layout, layout.words.length ? '#c9ddcf' : '#f1fae7');
  ctx.restore();
  for (const { row, x0, x1, start, end } of layout.words) {
    const fill = slipstreamWordFill({ start, end }, ms, reduced);
    if (fill <= 0 || x1 <= x0) continue;
    const edge = x0 + fill * (x1 - x0);
    const feather = Math.max(2, Math.min(layout.size * .12, (x1 - x0) * .23));
    ctx.save();
    bareStyle(ctx, layout.size, layout.family, layout.rtl);
    ctx.beginPath();
    ctx.rect(x0 - .6, row.y - layout.ascent - 2, Math.min(x1, edge + feather) - x0 + 1.2, layout.ascent + layout.descent + 4);
    ctx.clip();
    if (fill >= 1) ctx.fillStyle = '#ffedb6';
    else {
      const ink = ctx.createLinearGradient(edge - feather, 0, edge + feather, 0);
      ink.addColorStop(0, '#ffedb6');
      ink.addColorStop(1, '#ffedb600');
      ctx.fillStyle = ink;
    }
    ctx.fillText(row.text, layout.cx, row.y);
    ctx.restore();
  }
  if (!layout.notes.length) return;
  ctx.save();
  ctx.fillStyle = '#b9d0c9';
  ctx.font = '450 ' + layout.noteSize + 'px "Segoe UI", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  for (const note of layout.notes) {
    ctx.direction = RTL.test(note.text) ? 'rtl' : 'ltr';
    ctx.fillText(note.text, layout.cx, note.y);
  }
  ctx.restore();
}
