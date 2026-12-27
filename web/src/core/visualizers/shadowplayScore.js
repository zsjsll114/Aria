import { realWordsOf } from '../../parsers/wordTiming.js';
import { inspectLyricsContent } from '../spectralEmotion.js';

const keyOf = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const ENCORES = ['lantern', 'shoal', 'bridge', 'snow'];
const units = text => Array.from(text).reduce((n, c) => n + (c.codePointAt(0) > 255 ? 1 : .53), 0);
function timings(line, text, start, end) {
  const words = realWordsOf(line);
  if (!words) return [];
  const spans = [];
  let cursor = 0, previous = start;
  for (const word of words) {
    const token = String(word.text ?? '').trim();
    if (!token) continue;
    const at = text.indexOf(token, cursor);
    if (at < cursor || keyOf(text.slice(cursor, at)) || !Number.isFinite(word.start) ||
      !Number.isFinite(word.end) || word.start < previous - 1 || word.end <= word.start ||
      word.end > end + 1) return [];
    if (at > cursor) spans.push({ text: text.slice(cursor, at) });
    spans.push({ text: token, start: word.start, end: word.end });
    previous = word.end;
    cursor = at + token.length;
  }
  if (!cursor || keyOf(text.slice(cursor))) return [];
  if (cursor < text.length) spans.push({ text: text.slice(cursor) });
  return spans;
}

export function shadowScore(lines = []) {
  const rows = [];
  for (const [source, l] of lines.entries()) {
    const text = String(l?.original || l?.text || '').trim();
    const raw = l?.start ?? l?.time;
    if (raw === undefined || raw === null || raw === '' || !Number.isFinite(+raw) ||
      !text || !inspectLyricsContent([{ original: text }]).effectiveLineCount) continue;
    rows.push({ text, source, start: Math.max(0, +raw), l });
  }
  rows.sort((a,b) => a.start - b.start || a.source - b.source);
  const cues = rows.filter((r,i) => rows[i+1]?.start !== r.start);
  const first = new Map();
  let scene = 'bough', sceneStart = -Infinity;
  let debut = 0, repertoire = 0, nextExtra = 0, extraCuts = 0, visits = -Infinity, expanded = false;
  return cues.map(({text, source, start, l}, i) => {
    const next = cues[i+1]?.start ?? Infinity;
    const end = Math.min(next, l.end > start ? +l.end : l.duration > 0 ? start + +l.duration : Infinity);
    const spans = timings(l, text, start, end);
    const key = keyOf(text), length = units(text);
    const prior = first.get(key);
    const returns = length >= 3 && prior && start - prior.start >= 9000 && i - prior.i >= 2;
    if (!prior) first.set(key, {start, i});
    if (!i) debut = start;
    const committed = length >= 2 && end-start >= 1050;
    if (committed) repertoire++;
    // A stable cut is made on a substantial sung cue, never on a rapid one-
    // word run. Once the track has settled, rotate the scenery by accumulated
    // lyric time, not by guesses about what a line means or its song section.
    expanded ||= repertoire >= 5 && start - debut >= 18000;
    const special = returns && committed && scene !== 'wings' && start-visits >= 18000;
    const ready = start - sceneStart >= (expanded ? 6500 : 2550);
    if (!i || (committed && ready)) {
      let wanted;
      if (!expanded) wanted = returns ? 'wings' : length >= 12 ? 'ferry' : 'bough';
      else if (nextExtra && special && start - sceneStart >= 8600) wanted = 'wings';
      else {
        const original = length >= 12 ? 'ferry' : 'bough';
        // Keep the original cast in long tracks, but do not interrupt the
        // first pass through the four new sets or reset their rotation.
        if (++extraCuts > ENCORES.length && extraCuts % 3 === 0 && original !== scene) wanted = original;
        else wanted = ENCORES[nextExtra++ % ENCORES.length];
      }
      if (!i || wanted !== scene) { scene = wanted; sceneStart = start; }
      if (scene === 'wings') visits = start;
    }
    return { source, start, end, scene, sceneStart, text, spans,
      translation: l.translation && l.translation !== text ? String(l.translation) : '',
      romaji: l.romaji && l.romaji !== text && l.romaji !== l.translation ? String(l.romaji) : '' };
  });
}

export function shadowAt(cues, t) {
  let l = 0, r = cues.length;
  while (l < r) { const m = (l + r) >>> 1; if (cues[m].start <= t) l = m + 1; else r = m; }
  const last = cues[l-1];
  return { cue: last && t < last.end ? last : null, scene: last?.scene || 'bough', sceneStart: last?.sceneStart ?? 0 };
}

export function wordLight(ms, start, end) {
  return Math.max(0, Math.min(100, Math.round(100 * (ms-start)/(end-start))));
}

// Keep the release short enough that the last syllable fades behind the
// next attack, even in fast passages. Seeking to a time recreates its glow.
export function wordHeat(ms, start, end) {
  if (ms < start) return 0;
  if (ms < end) return 1;
  const release = Math.min(210, (end - start) * .65);
  return Math.round(32 * Math.max(0, 1 - (ms - end) / release) ** 2) / 32;
}
