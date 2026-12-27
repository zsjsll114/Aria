/* Echo Map — a map of *places* with a separate chronological travel log.
   Times stay in lyric milliseconds. Source indices (including filtered credits)
   survive for the poster studio. Never promote a guess to a chorus label. */
import { inspectLyricsContent, isInstrumentalTrack } from '../spectralEmotion.js';

export function hashText(value) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function randomStream(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const lyricText = line => String(line?.original || line?.text ||
  (Array.isArray(line?.words) ? line.words.map(w => w?.text || w?.word || '').join('') : '')).trim();
const signature = text => text.normalize('NFKC').toLowerCase()
  .replace(/[\p{P}\p{Z}\p{S}\s]/gu, '');
const filler = /^(?:oh|ah|hm|na|la|ya|yeah|woah|doo|hey|[哎呀啦哒噢哦啊嗯呜哈嘿喔])+$/iu;

function meaningful(s) {
  return (s.length >= 3 || /[\p{Script=Han}\p{Script=Hangul}]{2}/u.test(s)) && !filler.test(s) && !/^(.)\1+$/u.test(s);
}

// Find disjoint runs, not repeated strings in isolation. Hashes choose a
// drawing seed only: recurrence is decided by exact, normalised line text.
// Bounded look-ahead avoids quadratic suffix comparisons on long singalongs.
function repeats(cues) {
  const byText = new Map();
  const matches = new Map();
  const keys = cues.map(c => c.key);
  for (let at = 0; at < cues.length; at++) {
    if (!meaningful(keys[at])) continue;
    const starts = byText.get(keys[at]) || [];
    let best = 0;
    let first = -1;
    for (const a of starts) {
      const limit = Math.min(12, at - a, cues.length - at);
      if (limit < 2 || limit <= best) continue;
      let n = 1;
      let evidence = false;
      while (n < limit && keys[a + n] === keys[at + n]) {
        if (cues[a + n].start - cues[a + n - 1].start > 12500 ||
            cues[at + n].start - cues[at + n - 1].start > 12500) break;
        if (meaningful(keys[a + n]) && keys[a + n] !== keys[a]) evidence = true;
        n++;
      }
      if (evidence && n > best) {
        best = n;
        first = a;
      }
    }
    // One source per matched block. Later visits can match the same prefix
    // again, but are never merged with a *different* earlier position.
    if (first >= 0) matches.set(at, { first, length: best });
    if (starts.length >= 24) starts.splice(1, 1);
    starts.push(at);
    byText.set(keys[at], starts);
  }
  return matches;
}

function planStops(cues) {
  const candidates = repeats(cues);
  const segments = new Map();
  const owners = new Int32Array(cues.length).fill(-1);
  const mark = (at, length, home) => {
    owners.fill(at, at, at + length);
    segments.set(at, { length, home });
  };
  for (const [at, found] of candidates) {
    const { first, length } = found;
    if (owners[at] !== -1) continue;
    const existing = segments.get(first);
    if (existing && existing.length <= length) {
      mark(at, existing.length, existing.home);
    } else if (owners.subarray(first, first + length).every(x => x === -1)) {
      mark(first, length, first);
      mark(at, length, first);
    }
  }

  // Untagged passages become a series of stops. Larger natural pauses break
  // the route even if there are fewer than four lines in the current stop.
  const stopLength = Math.min(4, Math.max(1, Math.ceil(cues.length / 6)));
  const places = [];
  const visits = [];
  const homes = new Map();
  for (let i = 0; i < cues.length;) {
    const repeat = segments.get(i);
    let size = repeat?.length || 1;
    if (!repeat) {
      while (size < stopLength && i + size < cues.length && !segments.has(i + size)) {
        const prev = cues[i + size - 1], next = cues[i + size];
        if (next.start - prev.end > 2100 || next.start - prev.start > 8500) break;
        size++;
      }
    }
    const home = repeat?.home ?? i;
    let place = homes.get(home);
    if (!place) {
      place = { id: places.length, title: cues[i].text, visits: [] };
      places.push(place);
      homes.set(home, place);
    }
    const visit = {
      index: visits.length, first: i, count: size, place: place.id,
      start: cues[i].start, pass: place.visits.length,
    };
    for (let j = 0; j < size; j++) {
      cues[i + j].visit = visit.index;
      cues[i + j].slot = j;
    }
    place.visits.push(visit.index);
    visits.push(visit);
    i += size;
  }
  return { visits, places };
}

export function buildEchoRoute(lines, song = {}) {
  const rows = Array.isArray(lines) ? lines : [];
  const title = String(song?.title || song?.song || song?.name || '').trim();
  const artist = String(song?.artist || song?.singer || '').trim();
  const cues = [];
  const instrument = isInstrumentalTrack({ songData: song }).reason === 'title-strong-instrumental';
  let notice = false;
  if (!instrument) {
    for (let source = 0; source < rows.length; source++) {
      const line = rows[source];
      const text = lyricText(line);
      if (!text) continue;
      const tag = text.replace(/^[[(（【](.+)[\])）】]$/u, '$1').trim();
      if (/^(?:歌词加载中|正在加载歌词|loading lyrics)[.…\s]*$/iu.test(tag)) continue;
      if (tag !== text && /^(?:verse|chorus|bridge|pre[- ]?chorus|主歌|副歌|过渡)\s*\d*$/iu.test(tag)) continue;
      const content = inspectLyricsContent(tag);
      if (!content.effectiveLineCount) {
        // A missing lyric, an intro marker or a credits-only file is *not*
        // proof of an instrumental. Nor is a song with just one real line.
        if (/纯音乐|无人声|纯乐器|伴奏|instrumental/iu.test(text)) notice = true;
        continue;
      }
      const raw = line.start ?? line.time;
      if ((typeof raw !== 'number' && typeof raw !== 'string') || !String(raw).trim() || !Number.isFinite(Number(raw))) continue;
      const start = Math.max(0, Number(raw));
      const end = Number(line.end) > start ? Number(line.end) : start + (Number(line.duration) > 0 ? Number(line.duration) : 4200);
      cues.push({ source, text, key: signature(text), start, end, visit: -1, slot: 0 });
    }
  }
  cues.sort((a, b) => a.start - b.start || a.source - b.source);
  const { visits, places } = planStops(cues);
  const seed = hashText(cues.length ? cues.map(c => c.key).join('\n') : title + '\n' + artist);
  return { title, artist, seed, visits, places, cues,
    type: cues.length ? 'lyrics' : (instrument || notice) ? 'instrumental' : 'pending' };
}

// Keep every original space and punctuation mark, including when a source
// omits word separators. Unreliable timings never split the written line.
export function timedWords(line, text) {
  if (!Array.isArray(line?.words) || line.wordTiming === 'synthesized' ||
      /[\u0590-\u0dff\u200d]/u.test(text)) return [];
  const words = [];
  let pos = 0;
  for (const raw of line.words) {
    if (!raw) return [];
    const token = String(raw.text ?? raw.word ?? '').trim();
    if (!token) continue;
    const index = text.indexOf(token, pos);
    const start = Number(raw.start ?? raw.startTime);
    const end = Number(raw.end ?? raw.endTime ?? (start + Number(raw.duration)));
    if (index < 0 || !Number.isFinite(start) || !Number.isFinite(end) || end <= start ||
        start < (words.at(-1)?.start ?? 0) || /[\p{L}\p{M}\p{N}]/u.test(text.slice(pos, index))) return [];
    pos = index + token.length;
    words.push({ index, text: token, start, end });
  }
  return /[\p{L}\p{M}\p{N}]/u.test(text.slice(pos)) ? [] : words;
}

// Ink follows only supplied word boundaries, including pauses and backward
// seeks. The 1 ns tolerance matches cueAt's inverse offset rounding.
export function wordInkAt(word, ms, discrete = false) {
  const clock = ms + 1e-6;
  if (clock < word.start) return -1;
  if (clock >= word.end) return 100;
  // Half-percent steps match the default reveal; 100 is reserved for end.
  return discrete ? 0 : Math.min(99.5, Math.floor(200 * (clock - word.start) / (word.end - word.start)) * .5);
}

export function cueAt(cues, ms) {
  let lo = 0, hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    // 50.05 s + 650 ms can round to 50699.99999999999 ms after seeking.
    if (cues[mid].start <= ms + 1e-6) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

// The player supplies (audio milliseconds + offset) / 1000 to update().
// Invert exactly once for playback and for the timestamps in the index.
export function seekSeconds(cue, offset = 0, duration = Infinity) {
  const sec = (cue.start - (Number(offset) || 0)) / 1000;
  return Math.max(0, Math.min(sec, duration > 0 ? duration : Infinity));
}

// Geography depends only on the song and aspect, never on listening history.
// A winding traverse in landscape becomes a vertical trail on phones. Jitter
// is bounded inside the cell so adjacent stops never swap reading order.
export function surveyPlaces(count, seed, aspect) {
  if (count <= 1) return [{ x: .5, y: .5 }];
  const tall = aspect < 1;
  const wide = Math.max(.6, Math.min(4, tall ? 1 / aspect : aspect));
  const cols = Math.min(count, Math.max(2, Math.round(Math.sqrt(count * wide))));
  const rows = Math.ceil(count / cols);
  const random = randomStream(seed);
  const reverse = random() < .5;
  const tilt = random() < .5 ? -1 : 1;
  return Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / cols);
    const size = Math.min(cols, count - row * cols);
    const col = index % cols + (cols - size) / 2;
    const u = (col + .5 + .27 * (random() - .5)) / cols;
    const x = Boolean(row % 2) !== reverse ? 1 - u : u;
    const y = rows === 1
      ? .5 + tilt * (.23 * Math.cos(index * 2.48) + .14 * (random() - .5))
      : (row + .5 + .4 * (random() - .5)) / rows;
    return tall ? { x: y, y: x } : { x, y };
  });
}
