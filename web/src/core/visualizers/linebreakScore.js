// Plan shots once from the score. A frame is then a pure lookup, including
// when the player seeks backwards or the poster studio renders a single line.
const subjects = {
  flight: /折进|飛|飞|纸飞机|天空|空へ|wing|fly|sky|breeze/iu,
  harbour: /海|舟|船|岸|潮|波|湖|河|港|ocean|sea\b|wave|boat|shore/iu,
  roofs: /街|日落|夕|城|黄昏|屋顶|窗|sunset|street|city|home/iu,
  fan: /盛开|绽|拥抱|燃|心跳|光芒|bloom|shine|fire/iu,
  train: /駅|车|站|轨|路|旅|远方|离开|道|rail|train|away|road/iu,
  crane: /夜|月|梦|鹤|眠|night|dream|moon|crane/iu,
  postcard: /信|寄|写|封|想念|回忆|記憶|letter|remember|miss you/iu,
  balloon: /气球|云|雲|高空|升起|自由|balloon|cloud|freedom/iu,
  porthole: /灯塔|遠く|彼岸|航|方向|指引|lighthouse|guide|sail/iu,
  record: /唱片|旋律|节奏|回放|音乐|单曲|レコード|record|vinyl|melody|rhythm/iu,
  pinwheel: /风|風|夏|转动|童年|wind|summer|childhood/iu,
  bamboo: /竹|山|林|绿|蝉|清晨|緑|bamboo|green|forest/iu,
  koi: /鲤|鱼|魚|水|池|莲|涟漪|倒影|pond|fish|water|ripple/iu,
  fox: /狐狸|秋|落叶|陪伴|橙|fox|autumn|leaves/iu,
  snow: /雪|冬|寒|冷|暖|木屋|snow|winter|cold/iu,
  lanterns: /灯|燈|故乡|团圆|节日|花火|lantern|festival|hometown/iu,
  theatre: /舞台|掌声|聚光|歌唱|跳舞|stage|dance|sing\b|applause/iu,
  planet: /星|银河|宇宙|太空|永恒|未来|planet|galaxy|star|space/iu,
};
const shots = Object.keys(subjects);
const interludes = ['clouds', 'whale', 'fireworks'];
const framing = [
  ['flight', 'postcard', 'record', 'balloon', 'fox'],
  ['harbour', 'crane', 'pinwheel', 'porthole'],
  ['roofs', 'train', 'snow', 'planet'],
  ['fan', 'bamboo', 'koi', 'lanterns', 'theatre'],
];
const accents = {
  chorus: ['fan', 'theatre', 'pinwheel', 'record', 'planet'],
  bridge: ['crane', 'koi', 'bamboo'],
  outro: ['postcard', 'snow'],
  prechorus: ['roofs', 'balloon', 'lanterns'],
};

// Break ties from lyric content, independent of the clock or playback order.
function seedFor(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return hash >>> 0;
}

function chooseShot(history, phrase, role, press) {
  // Score the whole phrase so a place or image on line two can set the shot.
  // Recent shots have to give way even if the same word keeps coming back.
  const previous = framing.find((group) => group.includes(history.at(-1)));
  const accentsForRole = accents[press ? 'chorus' : role];
  let seed = seedFor(phrase);
  let best = -Infinity,
    selected;
  for (const shot of shots) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const last = history.lastIndexOf(shot);
    const distance = last < 0 ? Infinity : history.length - last;
    if (distance <= 8) continue;
    let score = seed / 4294967296;
    if (subjects[shot].test(phrase)) score += 8;
    if (accentsForRole?.includes(shot)) score += 3;
    if (previous?.includes(shot)) score -= 2;
    if (distance < shots.length) score -= 6 + (shots.length - distance) * 0.55;
    if (score > best) {
      best = score;
      selected = shot;
    }
  }
  return selected;
}

export function planLinebreakShots(cues, direction) {
  const history = [];
  let rest = seedFor(cues[0]?.text || '') % interludes.length;
  if (cues.length) cues[0].intro = rest;
  for (let first = 0; first < cues.length;) {
    const cue = cues[first];
    const hint = direction?.getLine(cue.source);
    const press = cue.kind === 'press' || hint?.sectionRole === 'chorus';
    const target = press ? 6200 : hint?.sectionRole === 'bridge' ? 9800 : 8000;
    let next = first + 1;
    for (; next < cues.length; next++) {
      const row = cues[next],
        prev = cues[next - 1];
      const age = row.start - cue.start;
      const gap = row.start - prev.end;
      const line = direction?.getLine(row.source);
      if (gap >= 1800) break;
      // A brief ad-lib or the second half of a call/response stays in shot.
      if (age < 3600 || (line?.pairSlot === 1 && age < 11000)) continue;
      if (row.kind !== prev.kind || line?.isSectionEntry || gap > 650) break;
      if (age >= target || (age >= target * 0.7 && (next - first >= 2 || /[。！？.!?]$/u.test(prev.text)))) break;
    }
    const phrase = cues
      .slice(first, next)
      .map((c) => c.text)
      .join(' ');
    const shot = chooseShot(history, phrase, hint?.sectionRole, press);
    history.push(shot);
    if (history.length > shots.length) history.shift();
    const start = first === 0 && cue.start < 2200 ? 0 : cue.start;
    const lastEnd = cues[next - 1].end;
    const interlude = !cues[next] || cues[next].start - lastEnd >= 4400;
    const end = interlude ? lastEnd + 2220 : cues[next].start;
    if (interlude) cues[next - 1].rest = ++rest;
    for (let i = first; i < next; i++) {
      cues[i].shot = shot;
      cues[i].shotStart = start;
      cues[i].shotEnd = end;
    }
    first = next;
  }
}

// Divide long instrumentals evenly so there is no split-second cut before the vocal.
function instrumental(start, end, ms, offset) {
  const length = end - start;
  const step = Number.isFinite(length) ? length / Math.max(1, Math.round(length / 12000)) : 12000;
  const index = Math.max(0, Math.floor((ms - start) / step));
  return {
    shot: interludes[(index + offset) % interludes.length],
    shotStart: start + index * step,
    shotEnd: start + (index + 1) * step,
  };
}

export function linebreakShotAt(cues, hit, ms) {
  const cue = cues[hit.index];
  if (!cue) {
    const first = cues[0];
    if (first?.shotStart === 0) return first;
    return instrumental(0, first?.start ?? Infinity, ms, first?.intro ?? 0);
  }
  const next = cues[hit.index + 1];
  if (hit.kind === 'empty' && cue.rest) {
    return instrumental(cue.shotEnd, next?.start ?? Infinity, ms, cue.rest);
  }
  return cue;
}
