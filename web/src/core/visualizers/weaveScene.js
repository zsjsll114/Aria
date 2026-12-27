import { surface, yarnChannels } from './weaveFabric.js';
import { stitchPixels, stitchTile } from './weaveLoom.js';

// A small chart in stitch coordinates. Lyrics choose the subject, never a
// network request or a random frame, so seeking restores the same tapestry.
const subjects = [
  ['sea', /海|浪|潮|帆|船|港|岸|河|江|湖|波|舟|渚|うみ|바다|\b(?:sea|ocean|waves?|tide|sail|river|shore|lake)\b/i],
  ['alpine', /山|森|松|林|雪|冬|峰|岭|樹|树|숲|\b(?:trees?|mountains?|snow|forest|winter|peaks?)\b/i],
  ['garden', /花|春|蝶|草|叶|夏|薇|桜|꽃|\b(?:flowers?|bloom|rose|garden|spring|summer|petals?)\b/i],
  ['village', /家|灯|街|城|窗|路|巷|屋|故乡|駅|집|\b(?:home|house|street|town|city|windows?|lights?)\b/i],
  ['night', /夜|星|月|梦|夢|宙|空|眠|밤|\b(?:night|stars?|moon|dreams?|sky|sleep)\b/i],
];

const feelings = [
  ['broken', /遗憾|错过|再见|分开|来不及|失去|忘了|破碎|goodbye|regret|broken/i],
  ['alone', /孤独|一个人|寂寞|孤单|独自|lonely|alone/i],
  ['longing', /思念|想你|想念|等你|寻找你|牵挂|miss you|longing/i],
  ['braid', /爱|拥抱|牵手|相遇|一起|love|together/i],
  ['zigzag', /愤怒|恨|呐喊|挣扎|angry|rage/i],
  ['fan', /释怀|自由|放下|放手|解脱|freedom|let go/i],
  ['echo', /曾经|回忆|记得|往事|从前|remember|memory/i],
];

export function chartForLine(text, section, cue = {}) {
  const phrase = text.toLowerCase().replace(/[\p{P}\s]/gu,'');
  let seed = 0;
  for (const char of phrase) seed = (Math.imul(seed,31)+char.codePointAt(0)) >>> 0;
  const match = subjects.find(([,re]) => re.test(text));
  const chorus = section === 'chorus';
  const feeling = feelings.find(([,re]) => re.test(text));
  const subject = match?.[0] || 'pattern';
  const plain = ['echo','fan','braid','diamonds'];
  const motif = feeling?.[0] || (chorus ? 'diamonds' : cue.isLongSustain ? 'longing'
    : section === 'bridge' ? 'alone' : plain[seed%plain.length]);
  return { subject, seed, chorus, motif, density:cue.charsPerSec || 3,
    moon: subject === 'night' || /月|夜|moon|night/i.test(text) };
}

// Mirror the repeats about the middle warp. Long notes have wider runs,
// dense phrases closer spacing. All motifs use the same stockinette loops.
function pattern(chart, cols, rows, put, mark) {
  const { motif, seed, chorus, density } = chart;
  const period = 2*Math.round(Math.max(8,16-density+(seed%4)));
  const mid = Math.floor(rows*.54);
  const height = Math.max(2, Math.min(mid-2,Math.round(rows*(chorus ? .37 : .29))));
  for (let x=0;x<cols;x++) {
    const phase = (x-Math.floor(cols/2))/period;
    const tri = 4*Math.abs(phase-Math.round(phase))-1;
    const wave = Math.cos(phase*Math.PI*2);
    const diamond = Math.round((1-tri)*height/2);
    const stroke = (offset,color,thickness=2) => {
      for (let t=0;t<thickness;t++) put(x,mid+Math.round(offset)+t,color);
    };
    if (motif==='alone') {
      // Sparse woven lozenges, never a floating line under the text.
      if (Math.abs(tri)>.62) {
        for (let j=0;j<Math.round((Math.abs(tri)-.62)*height);j++) {
          stroke(j,1,1);
          stroke(-j,1,1);
        }
      }
      continue;
    }
    if (motif==='braid' || motif==='longing') {
      const d = Math.round(motif==='braid' ? wave*height*.72 : 2+diamond*.65);
      const flip = Math.sin(phase*Math.PI*2)>0;
      stroke(flip ? d : -d, flip ? 1 : 2,3);
      stroke(flip ? -d : d, flip ? 2 : 1,3);
      if (diamond===height) mark(x,mid,3);
    } else if (motif==='fan') {
      for (let i=0;i<4;i++) stroke(height*.8-diamond*(.42+i*.39),[1,4,3,2][i]);
    } else if (motif==='zigzag') {
      for (let i=-1;i<=1;i++) stroke(tri*height*.65+i*3,i===0 ? 2 : 1);
    } else {
      if (motif==='broken' && Math.abs(tri)<.24) continue;
      for (const side of [-1,1]) {
        stroke(side*diamond,1);
        if (diamond>=4) stroke(side*(diamond-3),2);
        if (diamond>=7) stroke(side*(diamond-6),3);
        if (motif==='echo' || chorus) stroke(side*(height+2-diamond*.36),4,1);
      }
      if (diamond===height) mark(x,mid,3);
    }
    if (x%4<2) {
      put(x,rows-2,1);
      put(x,1,3);
    }
  }
}

// A compact jacquard chart. Every silhouette lives in stitch coordinates,
// including the horizon: a dark roof can't detach from its walls on resize.
// The same seed determines both the picture and the reprise of a verse.
export function weaveChart(width,height,chart) {
  const {subject,seed,moon} = chart;
  const pitch = Math.max(2,Math.round(Math.min(height/164,width/105)));
  const rows = Math.max(28,Math.min(44,Math.floor(height*.246/pitch)));
  const cols = Math.ceil(width/pitch);
  const grid = new Uint8Array(rows*cols);
  const sparks = [];
  const put = (x,y,c) => {
    if (x>=0 && x<cols && y>=0 && y<rows) grid[y*cols+x] = c;
  };
  const mark = (x,y,c) => {
    if (x<0 || x>=cols || y<0 || y>=rows) return;
    put(x,y,c);
    sparks.push([x,y]);
  };
  function stamp(cx,base,shape) {
    shape.forEach((line,i) => {
      for (let j=0;j<line.length;j++) {
        if (line[j]!=='.') put(cx+j-Math.floor(line.length/2),base+i-shape.length+1,+line[j]);
      }
    });
  }
  if (subject==='pattern') {
    pattern(chart,cols,rows,put,mark);
    return {pitch,cols,rows,grid,sparks};
  }
  const water = subject==='sea';
  const garden = subject==='garden';
  const alpine = subject==='alpine';
  const village = subject==='village';
  const phase = seed%37;
  const sun = Math.round(cols*(seed%2 ? .265 : .735));
  const sky = Math.round(rows*.265);
  const ridge = x => Math.round(rows*.59+Math.sin((x+phase)/17)*3+Math.sin(x/7)*1.7);
  const ground = x => Math.round(rows*.80+Math.sin((x-phase)/15)*2);
  const evergreen = (x,y,n) => {
    const dark = (x+phase)%2 ? 10 : 11;
    for (let j=0;j<n-1;j++) {
      const span = Math.max(0,Math.floor(j*.35+((j%4)-2)*.52));
      for (let i=-span;i<=span;i++) {
        const light = alpine && i<=0 && (j===0 || j%4===2 && i===-span);
        put(x+i,y-n+j,light ? 6 : i<0 ? 7 : dark);
      }
    }
    put(x,y-1,8);
    put(x,y,8);
  };
  function cabin(x,y,large) {
    const w = large ? 7 : 5;
    const floor = large ? 8 : 5;
    for (let i=-w;i<=w;i++) {
      const left = i<0;
      if (Math.abs(i)<w) {
        for (let j=0;j<floor;j++) {
          const wall = i>w-4 ? 9 : 6;
          const door = i>=-1 && i<=0 && j<4;
          const window = (Math.abs(i)===w-2 || Math.abs(i)===w-3) && j>=1 && j<=3;
          put(x+i,y-j,door ? 8 : window ? 3 : !j ? 7 : wall);
        }
      }
      const slope = w-Math.abs(i);
      for (let j=0;j<=slope;j++) {
        put(x+i,y-floor-j,!j ? 8 : left ? (alpine && j===slope ? 6 : 2) : 8);
      }
    }
    for (let j=3;j<=w;j++) put(x+w-3,y-floor-j,7);
    put(x+w-2,y-floor-w,7);
    if (large) {
      stamp(x+1,y-floor-2,['.6.','666','.6.']);
      stamp(x+w-2,y-floor-w-2,['...99','..9..','99...']);
    }
    mark(x-w+2,y-2,3);
    mark(x+w-2,y-2,3);
  }

  if (!garden) {
    // The moon has a tapering, unfilled crescent rather than a second disc.
    const radius = moon ? 6 : 5;
    for (let y=-radius;y<=radius;y++) {
      for (let x=-radius;x<=radius;x++) {
        const d = x*x+y*y;
        if (d<=radius*radius+1 && (!moon || (x-3)**2+(y+2)**2>30)) {
          put(sun+x,sky+y,moon && d<20 ? 6 : 3);
        }
      }
    }
    for (let x=8+seed%11;x<cols;x+=moon ? 13 : 29) {
      const y = 3+((x*7+phase)%10);
      if (Math.abs(x-sun)<10) continue;
      if (moon) {
        if (x%4===0) stamp(x,y+2,['..3..','..6..','36363','..6..','..3..']);
        else if (x%4<3) stamp(x,y+1,['.3.','363','.3.']);
        mark(x,y,6);
        put(x+5,y-2,3);
      } else if ((x+seed)%3!==0) {
        stamp(x,y+1,['11...11','..1.1..','...1...']);
        if (x%2) stamp(x+7,y-2,['11.11','..1..']);
      } else {
        stamp(x,y+3,['....666....','..6666666..','66666666666','...99999999']);
      }
    }
  }

  if (water) {
    const mirror = sun>cols/2;
    const boat = Math.round(cols*(mirror ? .416 : .584));
    const tower = Math.round(cols*(mirror ? .126 : .874));
    const waterline = rows-13;
    for (let x=0;x<cols;x++) {
      const beach = Math.abs(x-tower);
      const bank = Math.round(waterline-5+Math.min(6,beach*.24)+Math.sin(x/6));
      const bay = 1-Math.min(1,Math.abs(x-boat)/21);
      const peak = Math.round(rows*.60+2.7*Math.sin((x+phase)/11)+1.6*Math.sin(x/4)+bay*9);
      for (let y=peak;y<=waterline;y++) {
        if (y>=bank) put(x,y,y===bank ? 4 : 7);
        else put(x,y,5);
      }
      for (let y=waterline;y<rows;y++) {
        const j = y-waterline;
        const ripple = Math.round(1.4*Math.sin((x+phase)/6)+.8*Math.sin((x-2*j)/3));
        const crest = (j-ripple+8)%7;
        let hue = [6,9,5,5,7,7,5][crest];
        if (j<2) hue = j===0 ? 7 : 5;
        if (Math.abs(x-sun)<3+Math.floor(j/2) && (j+x)%5 && j%2) hue=3;
        if (j>9 && (x+phase)%8<3) hue=7;
        put(x,y,hue);
      }
      if ((x+phase)%18===0) mark(x,waterline+4+(x%5),6);
    }
    // A striped lantern tower, an asymmetric cutter with a leeward jib
    // and a thin wake are different weights against the quieter headland.
    for (let i=-5;i<=5;i++) {
      for (let y=waterline-4;y<waterline;y++) put(tower+i,y,y===waterline-4 ? 4 : 7);
    }
    stamp(tower,waterline-4,[
      '...2...','..222..','.22222.','..767..','..737..','.77777.',
      '..666..','..666..','..222..','..222..','.66666.','.66666.',
      '.22222.','.22222.','.66766.','7767677',
    ]);
    mark(tower,waterline-15,3);
    const keel = waterline+4;
    put(boat,keel-5,7);
    for (let i=0;i<17;i++) {
      const y = keel-6-i;
      put(boat,y,7);
      if (i>=14) {
        for (let dx=1;dx<=5;dx++) put(boat+dx,y+(dx>3 ? 1 : 0),2);
      } else {
        const luff = Math.round((14-i)*.72+Math.sin(Math.PI*i/14)*1.2);
        for (let k=1;k<=luff;k++) put(boat-k,y,k===luff ? 8 : i%8===0 ? 3 : 2);
        const jib = Math.round((13-i)*.66);
        for (let k=2;k<=jib;k++) put(boat+k,y,k===jib ? 9 : 6);
      }
    }
    stamp(boat,keel,[
      '...........7...........',
      '77777777777777777777777',
      '.883333333333333333388.',
      '...77777777777777777...',
      '.....7777777777777.....',
    ]);
    for (let k=-14;k<=15;k++) if (k%6!==1) put(boat+k,keel+1+(k%3===0 ? 1 : 0),6);
  } else {
    for (let x=0;x<cols;x++) {
      const fold = ridge(x);
      const foot = ground(x);
      const back = Math.round(rows*.47+Math.sin((x+phase)/19)*3+Math.cos(x/6)*2);
      const period = Math.round(rows*1.25);
      const side = (x+phase)%period-Math.floor(period/2);
      const altitude = 6+(Math.floor((x+phase)/period)*11+seed)%9;
      const crest = Math.round(altitude+Math.abs(side)*.54+.87*Math.sin(x*.84));
      for (let y=Math.min(back,alpine ? crest : fold);y<rows;y++) {
        let dye = 5;
        if (alpine && y>=crest) {
          const snow = Math.abs(side)<9 && y-crest<=2+Math.round(Math.cos(x*1.16));
          dye = snow ? 6 : side<0 ? 5 : 7;
        }
        if (y>=fold) dye = y===fold ? 9 : 4;
        if (y>=foot) dye = y===foot ? 3 : garden ? 4 : 7;
        if (y>=rows-5 && (x+2*y+phase)%11<3) dye = garden ? 7 : 4;
        put(x,y,dye);
      }
    }
    if (garden) {
      // Three different flowers with split leaves and a drifting butterfly.
      const blossoms = [
        ['.22.22.','2222222','2222222','.22222.','..888..'],
        ['..666..','.66.66.','6633366','6633366','.66.66.','..666..'],
        ['..2222..','.222222.','22266222','22633622','22266222','.822228.','..8888..'],
      ];
      let k = seed%3;
      for (let x=6+phase%5;x<cols-4;x+=10+(x+phase)%6) {
        const y = ground(x)-7-((x*17+phase)%10);
        const sign = k%2 ? -1 : 1;
        for (let j=y;j<=ground(x);j++) {
          const u = x+Math.round(sign*Math.sin((j-y)*.25));
          put(u,j,10);
          if (j===y+4 || j===y+8) {
            const dir = j===y+4 ? sign : -sign;
            for (let d=1;d<5;d++) {
              put(u+d*dir,j-Math.floor(d/2),11);
              put(u+d*dir,j+1-Math.floor(d/2),10);
            }
          }
        }
        stamp(x,y,blossoms[k%3]);
        mark(x,y-2,k%3 ? 3 : 2);
        k++;
      }
      for (let x=13+seed%17;x<cols-8;x+=49) {
        stamp(x,8+(x%4),['33..7..33','333.7.333','.8277728.','..22722..','..2.7.2..']);
        mark(x+3,6+x%4,3);
      }
    } else {
      let k = 0;
      for (let x=9+phase%6;x<cols-6;) {
        const house = village ? k%4!==2 : (alpine ? (k+seed)%9===2 : (k+seed)%4===2);
        if (house) {
          const large = !!((x+seed)%3);
          cabin(x,ground(x)+1,large);
          x+=large ? 19 : 16;
        } else {
          evergreen(x,ground(x)+1,8+(x+phase)%9);
          x+=9+(x+seed)%5;
        }
        k++;
      }
    }
  }
  return {pitch,cols,rows,grid,sparks};
}

export function knitScene(width,height,chart,colors) {
  const {pitch,cols,rows,grid,sparks} = weaveChart(width,height,chart);
  const canvas = surface(width,rows*pitch);
  const ctx = canvas.getContext('2d');
  const dyes = [...colors,'#fff5db','#284756','#7b3428','#c0cdba','#142f33','#205348'];
  // Stamp premixed colour samples into one upload. A 1280px sea used
  // to cost more than 4000 canvas draws at exactly the next downbeat.
  const yarn = dyes.map(color=>new Uint32Array(stitchPixels(pitch,yarnChannels(ctx,color),.72).buffer));
  const image = ctx.createImageData(width,canvas.height);
  const pixels = new Uint32Array(image.data.buffer);
  for (let i=0;i<grid.length;i++) {
    if (!grid[i]) continue;
    const x = i%cols;
    const y = Math.floor(i/cols);
    const inset = Math.min(x,cols-1-x);
    if (inset<Math.abs(y-rows*.63)*.39) continue;
    const stamp = yarn[grid[i]];
    const end = Math.min(pitch,width-x*pitch);
    for (let r=0;r<pitch;r++) {
      const at = (y*pitch+r)*width+x*pitch;
      for (let j=0;j<end;j++) pixels[at+j] = stamp[r*pitch+j];
    }
  }
  ctx.putImageData(image,0,0);
  return {canvas,abstract:chart.subject==='pattern',height:canvas.height,pitch,sparks,
    glint:stitchTile(Math.max(8,pitch*2),dyes[6])};
}

// The picture is already legible as a quieter underdrawing on the first
// syllable. Dye the courses on the lyric clock instead of pushing an
// incomplete landscape up by one whole row with every few frames.
export function drawScene(ctx,scene,bottom,progress,rtl,ms,motion,beat) {
  const {canvas,height,pitch,sparks,glint} = scene;
  const w = canvas.width;
  const top = bottom-height;
  const opacity = ctx.globalAlpha;
  ctx.save();
  // A few adjacent strips approximate the dyed fringe. No intermediate
  // full-width canvas, per-column readback, or hard cut through the sun.
  const feather = Math.min(pitch*3,Math.max(pitch,Math.round(w/68)));
  const head = Math.round((w+6*feather)*progress);
  let x = 0;
  for (let i=0;i<=7 && x<w;i++) {
    const to = Math.min(w,i===7 ? w : head-(6-i)*feather);
    if (to<=x) continue;
    const left = rtl ? w-to : x;
    ctx.globalAlpha = opacity*(1-.39*i/7);
    ctx.drawImage(canvas,left,0,to-x,height,left,top,to-x,height);
    x=to;
  }
  if (motion) {
    for (const [col,r] of sparks) {
      const fraction = (col+.5)*pitch/w;
      if ((rtl ? 1-fraction : fraction)>progress) continue;
      ctx.globalAlpha = opacity*Math.min(1,motion*(.22+.21*Math.cos(ms*.003+col)+.4*beat));
      ctx.drawImage(glint,col*pitch,top+r*pitch,pitch,pitch);
    }
  }
  ctx.restore();
}
