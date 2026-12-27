import paths from './mistData/paths.js';

// Rounded manuscript. Coordinates are in hundredths of an em. The first
// number is the advance. Repeat a corner to keep it sharp when smoothing.
// Caps start at 12, lowercase at 33, baseline at 77, descenders end at 97.
const oval = [45,42,40,32,23,32,10,42,8,60,15,76,31,79,44,69,46,54,45,42];
const arch = [10,52,16,36,29,32,43,37,45,51,45,77];
const ring = [32,12,17,13,8,29,8,58,17,75,33,79,50,71,56,52,54,27,45,13,32,12];
const latin = {
  A:[61,[6,77,30,12,30,12,55,77],[15,54,46,54]],
  B:[59,[10,77,10,12],[10,12,35,11,48,18,48,33,36,43,10,43],[28,43,49,46,52,60,46,74,31,78,10,77]],
  C:[60,[52,21,42,11,24,12,11,26,8,51,15,71,32,79,46,75,53,68]],
  D:[63,[10,12,10,77],[10,12,33,12,50,23,55,42,52,62,37,76,10,77]],
  E:[54,[47,12,10,12,10,12,10,77,10,77,48,77],[10,43,41,43]],
  F:[53,[10,77,10,12,10,12,47,12],[10,44,40,44]],
  G:[64,[53,21,43,11,25,12,11,26,8,52,16,72,33,79,54,73,54,73,54,48,54,48,34,48]],
  H:[63,[10,12,10,77],[53,12,53,77],[10,43,53,43]],
  I:[38,[6,12,32,12],[19,12,19,77],[6,77,32,77]],
  J:[49,[19,12,40,12],[38,12,38,60,34,75,18,79,7,69]],
  K:[59,[10,12,10,77],[50,12,10,53],[26,37,52,77]],
  L:[51,[10,12,10,77,10,77,45,77]],
  M:[76,[9,77,11,12,11,12,38,58,38,58,65,12,65,12,67,77]],
  N:[64,[10,77,10,12,10,12,54,77,54,77,54,12]],
  O:[64,ring],
  P:[56,[10,77,10,12,10,12,32,12,47,19,48,36,37,47,10,47]],
  Q:[65,ring,[37,58,59,83]],
  R:[59,[10,77,10,12,10,12,32,12,47,19,48,35,37,46,10,46],[29,46,52,77]],
  S:[55,[47,20,38,11,20,12,9,24,15,38,41,47,49,58,45,72,30,79,15,76,7,68]],
  T:[57,[5,12,52,12],[29,12,29,77]],
  U:[62,[10,12,10,58,15,74,31,79,47,74,52,59,52,12]],
  V:[60,[6,12,30,77,30,77,54,12]],
  W:[81,[6,12,23,77,23,77,41,25,41,25,58,77,58,77,75,12]],
  X:[59,[7,12,52,77],[51,12,7,77]],
  Y:[57,[5,12,29,48,29,48,52,12],[29,48,29,77]],
  Z:[56,[8,12,48,12,48,12,7,77,7,77,49,77]],
  a:[56,oval,[45,33,45,70,48,77]],
  b:[55,[10,10,10,77],[10,48,15,35,32,31,45,42,47,60,39,76,22,79,10,69]],
  c:[48,[41,39,32,31,17,34,8,47,9,66,20,78,34,77,42,71]],
  d:[56,oval,[46,10,45,77]],
  e:[51,[9,55,42,53,42,53,41,39,30,31,16,35,8,49,10,68,22,78,35,77,43,71]],
  f:[36,[33,12,25,9,15,15,14,30,14,77],[5,34,30,34]],
  g:[55,oval,[45,33,45,78,41,93,25,99,12,92]],
  h:[55,[10,10,10,77],arch],
  i:[22,[11,34,11,77],[11,16,11,18]],
  j:[24,[14,34,14,84,10,96,0,97],[14,16,14,18]],
  k:[48,[10,10,10,77],[40,33,10,61],[23,49,43,77]],
  l:[25,[10,10,10,67,12,76,17,77]],
  m:[79,[10,33,10,77],[10,50,16,35,29,32,39,40,39,77],[39,49,46,34,59,32,69,40,69,77]],
  n:[55,[10,33,10,77],arch],
  o:[54,[26,33,14,35,8,49,10,67,20,78,35,77,45,66,45,47,39,35,26,33]],
  p:[55,[10,33,10,97],[10,47,17,34,32,31,45,42,47,60,39,76,23,79,10,69]],
  q:[55,oval,[45,33,45,97]],
  r:[38,[10,34,10,77],[10,54,16,39,26,32,33,33]],
  s:[45,[37,39,29,31,14,34,8,44,14,52,33,57,39,65,32,76,17,79,7,71]],
  t:[36,[15,19,15,64,18,76,30,76],[4,34,30,34]],
  u:[55,[10,33,10,61,13,74,25,79,39,73,45,58],[45,33,45,77]],
  v:[49,[6,33,24,77,24,77,43,33]],
  w:[70,[6,33,20,77,20,77,35,41,35,41,50,77,50,77,64,33]],
  x:[48,[7,34,41,77],[41,34,7,77]],
  y:[49,[6,33,24,76],[43,33,19,90,13,97,5,97]],
  z:[46,[7,34,39,34,39,34,7,77,7,77,40,77]],
  ' ':[34], "'":[20,[12,12,8,25]], '’':[20,[12,12,11,20,7,25]],
  '.':[22,[11,75,11,77]], ',':[23,[13,74,12,82,7,88]],
  '!':[24,[12,12,12,58],[12,75,12,77]],
  '?':[47,[7,24,16,12,32,12,41,23,37,37,24,46,22,58],[22,75,22,77]],
  '-':[37,[6,54,31,54]]
};

export function latinAdvance(char) {
  if (Object.hasOwn(latin,char)) return latin[char][0]/100;
}

const punctuation = {
  '，':'4839','。':'3746584937','！':'4146 4849','？':'12316173554546 4849',
  '、':'3456','…':'1516 4546 7576'
};

export function penLines(char) {
  if (Object.hasOwn(latin,char)) {
    const [advance,...strokes]=latin[char];
    return strokes.map(coords=>Array.from({length:coords.length/2},(_,i)=>[
      .5+(coords[i*2]-advance/2)/100,coords[i*2+1]/100
    ]));
  }
  if (Object.hasOwn(punctuation,char)) {
    return punctuation[char].split(' ').map(s=>s.match(/../g).map(p=>[p[0]/10,p[1]/10]));
  }
  if (!Object.hasOwn(paths,char)) return [];
  const bytes=atob(paths[char]);
  const out=[];
  let i=0;
  const coordinate=()=>(bytes.charCodeAt(i++)*4.8-96)/1024;
  while (i<bytes.length) {
    const count=bytes.charCodeAt(i++);
    out.push(Array.from({length:count},()=>[coordinate(),coordinate()]));
  }
  return out;
}

// Round the corners, then measure the resulting path. A long sweep gets
// more of the syllable than a dot, with a small pause between strokes.
export function penPlan(char) {
  const strokes = [];
  let total=0;
  for (const line of penLines(char)) {
    const points = [line[0]];
    for (let i=1;i<line.length-1;i++) {
      const prev=line[i-1], p=line[i], next=line[i+1];
      for (let n=0;n<4;n++) {
        const t=n/4;
        points.push(p.map((v,k)=>v+((prev[k]-v)*(1-t)**2+(next[k]-v)*t*t)*.5));
      }
    }
    points.push(line.at(-1));
    const start=total;
    const lengths=[total];
    for (let i=1;i<points.length;i++) {
      total+=Math.hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]);
      lengths.push(total);
    }
    strokes.push({points,lengths,start,end:total});
    total+=.085;
  }
  return {strokes,total};
}

export function tracePen(ctx,plan,fraction) {
  // Previous letters in the active row are traced on every pen movement.
  // Reuse their completed paths, but keep the live stroke time-dependent.
  const complete=fraction>=1 && typeof Path2D==='function';
  if (complete && plan.outline) {
    ctx.stroke(plan.outline);
    return;
  }
  const path=complete ? new Path2D() : ctx;
  const distance=plan.total*fraction;
  let tip;
  if (!complete) ctx.beginPath();
  for (const {points,lengths,start,end} of plan.strokes) {
    if (distance<=start) break;
    path.moveTo(...points[0]);
    for (let i=1;i<points.length;i++) {
      if (distance<lengths[i]) {
        const t=(distance-lengths[i-1])/(lengths[i]-lengths[i-1]);
        tip=points[i].map((v,k)=>points[i-1][k]+(v-points[i-1][k])*t);
        path.lineTo(...tip);
        break;
      }
      path.lineTo(...points[i]);
    }
    if (distance<end) break;
  }
  if (complete) {
    plan.outline=path;
    ctx.stroke(path);
  } else ctx.stroke();
  return tip;
}

