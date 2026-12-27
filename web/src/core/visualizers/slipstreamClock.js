import { inspectLyricsContent } from '../spectralEmotion.js';
import { glide } from './slipstreamField.js';

const strengths = Object.freeze({ verse: .06, prechorus: .53, chorus: 1, bridge: .22, interlude: .02, outro: .08 });

export function compileSlipstream(lines, direction = () => null) {
  const cues = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const text = String(line?.original || line?.text || '').trim();
    const raw = line?.start ?? line?.time;
    if (!text || raw == null || !String(raw).trim() || !Number.isFinite(Number(raw)) ||
        !inspectLyricsContent([{ original: text }]).effectiveLineCount) continue;
    const start = Math.max(0, Number(raw));
    const end = Number(line.end), duration = Number(line.duration);
    const exact = Number.isFinite(end) && end > start ? end :
      Number.isFinite(duration) && duration > 0 ? start + duration : null;
    const role = direction(index)?.sectionRole;
    cues.push({ index, start, exact, line, energy: Object.hasOwn(strengths, role) ? strengths[role] : strengths.verse });
  }
  cues.sort((a, b) => a.start - b.start || a.index - b.index);
  const unique = cues.filter((cue, i) => cue.start !== cues[i + 1]?.start);
  for (let i = 0; i < unique.length; i++) {
    const cue = unique[i], next = unique[i + 1];
    // Keep a line active until the next line unless there is a supplied end;
    // line-only LRC cannot tell where an instrumental break starts.
    cue.end = Math.min(next?.start ?? Infinity, cue.exact ?? next?.start ?? cue.start + 4900);
  }
  return unique;
}

export function slipstreamAt(cues, timeMs, reduced = false) {
  let lo = 0, hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cues[mid].start <= timeMs + 1e-6) lo = mid + 1;
    else hi = mid;
  }
  const i = lo - 1, cue = cues[i], previous = cues[i - 1], next = cues[i + 1];
  if (!cue) return { i, settled: 1, energy: 0, retreat: 1, showText: false };
  const gap = Math.max(0, (next?.start ?? Infinity) - cue.end);
  const quietFor = timeMs - cue.end;
  const hasBreak = gap >= 920;
  const retreat = hasBreak ? glide((quietFor - 160) / Math.min(gap * .65, 880)) : 0;
  const joined = previous && cue.start - previous.end < 1500;
  const settled = reduced || !joined ? 1 : glide((timeMs - cue.start) / 470);
  const oncoming = next && next.start - cue.end < 600 ?
    glide((timeMs - next.start + 460) / 460) * .26 : 0;
  const energy = (joined ? previous.energy + (cue.energy - previous.energy) * settled :
    cue.energy * (reduced ? 1 : glide((timeMs - cue.start + 120) / 570)));
  return {
    i, settled, previous: joined ? i - 1 : -1,
    energy: energy + ((next?.energy ?? energy) - energy) * oncoming,
    retreat,
    showText: !hasBreak || quietFor < 1050,
  };
}
