import { realWordsOf } from '../../parsers/wordTiming.js';
import { inspectLyricsContent } from '../spectralEmotion.js';
import { planLinebreakShots } from './linebreakScore.js';

export const linebreakClamp = (n, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
export const linebreakEase = n => {
  const t = linebreakClamp(n);
  return t * t * (3 - 2 * t);
};

const useful = /[\p{L}\p{M}\p{N}]/u;
const textOf = l => String(l?.original || l?.text || '').trim();
const signature = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function verifiedLinebreakWords(line, text, low = -Infinity, high = Infinity) {
  const spans = [];
  let from = 0;
  for (const word of realWordsOf(line) || []) {
    const token = String(word?.text ?? word?.word ?? '').trim();
    if (!token) continue;
    const at = text.indexOf(token, from);
    const start = Number(word.start);
    const end = Number(word.end);
    if (at < from || useful.test(text.slice(from, at)) || !Number.isFinite(start) ||
        !Number.isFinite(end) || end <= start || start < low - 100 || end > high + 100 ||
        start < (spans.at(-1)?.start ?? -Infinity)) return [];
    from = at + token.length;
    spans.push({ at, to: from, start, end });
  }
  return useful.test(text.slice(from)) ? [] : spans;
}

function markRefrains(cues) {
  // A distinct pair repeating away from its first occurrence is a stronger cue than
  // a repeated ad-lib or a heuristic based on where we are in the song.
  const pairs = new Map();
  const singles = new Map();
  for (let i = 0; i < cues.length; i++) {
    const current = cues[i], next = cues[i + 1];
    const key = current.key;
    if (key.length >= 10 || (key.length >= 7 && /[\u3400-\u9fff]/u.test(current.text))) {
      const list = singles.get(key) || [];
      list.push(i);
      singles.set(key, list);
    }
    if (!next || key.length < 4 || next.key.length < 4 || next.key === key ||
        next.start - current.start > 9700 || next.start - current.end > 1550) continue;
    const pair = key + '\0' + next.key;
    const seen = pairs.get(pair) || [];
    seen.push(i);
    pairs.set(pair, seen);
  }
  for (const hits of pairs.values()) {
    if (hits.length < 2 || cues[hits.at(-1)].start - cues[hits[0]].start < 11000) continue;
    for (const i of hits) cues[i].refrain = cues[i + 1].refrain = true;
  }
  for (const hits of singles.values()) {
    if (hits.length < 3) continue;
    const first = cues[hits[0]].start, last = cues[hits.at(-1)].start;
    if (last - first >= 20500 && hits.some(i => cues[i].start - first >= 5500 && last - cues[i].start >= 5500)) {
      for (const i of hits) cues[i].refrain = true;
    }
  }
}

export function compileLinebreak(lines, chorusSegments = [], direction = null) {
  const sorted = [];
  const segments = (Array.isArray(chorusSegments) ? chorusSegments : []).filter(Boolean)
    .map(seg => [Number(seg.start) * 1000, Number(seg.end) * 1000])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b - a >= 900);
  for (const [source, line] of lines.entries()) {
    const text = textOf(line);
    const rawStart = line?.start ?? line?.time;
    if (!text || rawStart == null || !String(rawStart).trim() ||
        !Number.isFinite(Number(rawStart)) ||
        !inspectLyricsContent([{ original: text }]).effectiveLineCount) continue;
    const start = Math.max(0, Number(rawStart));
    const end = Number(line.end), duration = Number(line.duration);
    const givenEnd = Number.isFinite(end) && end > start ? end :
      Number.isFinite(duration) && duration > 0 ? start + duration : null;
    const translation = String(line.translation ?? '').trim();
    const romaji = String(line.romaji ?? '').trim();
    sorted.push({
      source, text, start, givenEnd, line, key: signature(text),
      translation: translation !== text ? translation : '',
      romaji: romaji !== text && romaji !== translation ? romaji : '',
      refrain: false, kind: 'letter',
    });
  }
  sorted.sort((a, b) => a.start - b.start || a.source - b.source);
  const cues = sorted.filter((cue, i) => cue.start !== sorted[i + 1]?.start);
  cues.forEach((cue, i) => {
    const next = cues[i + 1]?.start ?? Infinity;
    const rawEnd = Math.min(cue.givenEnd ?? (Number.isFinite(next) ? next : cue.start + 6000), next);
    const words = verifiedLinebreakWords(cue.line, cue.text, cue.start, rawEnd);
    const lastWord = words.reduce((end, w) => Math.max(end, w.end), cue.start);
    // An LRC-only line can legitimately last until the following cue. Only known
    // line ends or real word timings can make an earlier instrumental rest.
    cue.end = Math.max(cue.start + .01, Math.min(rawEnd, words.length ? lastWord + 275 : Infinity));
    cue.words = words;
    delete cue.line;
    delete cue.givenEnd;
  });
  markRefrains(cues);
  for (const cue of cues) {
    const middle = (cue.start + cue.end) * .5;
    const explicit = segments.some(([a, b]) => middle >= a && middle < b);
    cue.kind = explicit || cue.refrain ? 'press' : 'letter';
  }
  planLinebreakShots(cues, direction);
  return cues;
}

export function linebreakAt(cues, ms) {
  let lo = 0, hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cues[mid].start <= ms + 1e-6) lo = mid + 1;
    else hi = mid;
  }
  const index = lo - 1, cue = cues[index];
  if (!cue) return { index, kind: 'empty', amount: 0, canLead: false };
  const prior = cues[index - 1], next = cues[index + 1];
  const since = ms - cue.start, tail = ms - cue.end;
  const gap = (next?.start ?? Infinity) - cue.end;
  const canLead = Boolean(prior && cue.start - prior.end < 1040);
  if (gap >= 1200 && tail >= 360) {
    return {
      index, kind: tail < 2220 ? 'echo' : 'empty', canLead,
      amount: 0,
    };
  }
  if (cue.kind === 'press') {
    const continuous = canLead && prior.kind === 'press';
    const release = gap >= 1200 ? 1 - linebreakEase((tail + 135) / 515) : 1;
    return { index, kind: 'press', amount: release * (continuous ? 1 : .13 + .87 * linebreakEase(since / 465)),
      canLead };
  }
  const leavingPress = canLead && prior.kind === 'press';
  return { index, kind: 'letter', amount: leavingPress ? 1 - linebreakEase(since / 540) : 0, canLead };
}
