import { clothPlate, noise, ribbon, surface, yarnChannels } from './weaveFabric.js';

// The draft selects the top thread at each crossing. Drawing consecutive
// floats as a single strip keeps the edges unbroken over adjacent picks.
export function warpOnTop(col, row) {
  const x = Math.abs(col % 16);
  const y = Math.abs(row % 16);
  const a = Math.min(x, 16 - x);
  const b = Math.min(y, 16 - y);
  if (b === 0 || b === 8) return (a + b) % 2 === 0;
  if (b === 1 || b === 7) return a % 4 !== 2;
  return ((a + b) % 4 < 2) !== (b > 4);
}

export function loomGeometry(w, h, scale, thickness, controlsTop = h*.87) {
  const unit = Math.max(3, Math.round(Math.min(w/72, h/46, 19*scale) * thickness));
  const side = Math.max(4, Math.round(h*.16/unit));
  const bottom = Math.round(h*.78);
  const depth = Math.max(2,Math.round(h*.092/unit));
  // The embroidered skyline sits clear of the actual player controls.
  // Only unfinished warp ends run behind them: never shear houses or sails.
  const hem = Math.round(Math.max(h*.59,Math.min(h*.855,controlsTop-h*.016)));
  const edge = x => hem+Math.round(h*(.007+.026*(1-x/w)+.008*Math.sin(5*x/w)));
  return { unit, depth, edge, hem, side, top: side*unit, bottom, rail: bottom + Math.round(h*.15/unit)*unit };
}

const clamp = x => Math.min(1,Math.max(0,x));
const ease = x => x*x*(3-2*x);

// Keep one continuous selvedge for the song. Each phrase owns an interval,
// so a rewind only changes the crop, never the design of earlier stitches.
export function songBorder(phrases, width, unit) {
  const starts = [];
  let total = 0;
  for (const { text, credit } of phrases) {
    starts.push(total);
    if (text && !credit) total += Math.max(4,Math.min(18,Array.from(text).length));
  }
  starts.push(total);
  const pitch = Math.max(2,Math.round(unit*.39));
  const cols = Math.max(1,Math.ceil(width/pitch),Math.min(width,total));
  const at = i => total ? Math.round(cols*starts[i]/total) : 0;
  return {
    pitch, cols, at,
    extent(i, progress) {
      if (i<0 || !total) return 0;
      const end = at(i)+(at(i+1)-at(i))*clamp(progress);
      return Math.round(width*end/cols);
    },
  };
}

export function knitBorder(phrases,width,unit,colors) {
  const border = songBorder(phrases,width,unit);
  const {pitch,at} = border;
  const strip = surface(border.cols*pitch,pitch*7);
  const ctx = strip.getContext('2d');
  const yarn = colors.map(color=>[ribbon(pitch,color,false),ribbon(pitch,color,true)]);
  const lyrics = phrases.filter(p=>p.text && !p.credit);
  let keepsake;
  for (let i=0;i<phrases.length;i++) {
    const {seed,chorus} = phrases[i];
    const dye = chorus ? 2 : [1,4,3,1][seed%4];
    for (let x=at(i);x<at(i+1);x++) {
      const offset = Math.abs((x-at(i))%8-4);
      for (let y=0;y<7;y++) {
        const d = offset+Math.abs(y-3);
        const tone = d===3 || d===4 ? dye : d<2 ? (chorus ? 3 : 2) : 0;
        ctx.drawImage(yarn[tone][(x+y)%2],x*pitch,y*pitch);
      }
    }
  }
  return (target,index,progress,rtl,finish=0,bandTop=0) => {
    const span = border.extent(index,progress);
    if (!span) return;
    target.save();
    if (rtl) target.transform(-1,0,0,1,width,0);
    const trim = Math.min(strip.height,Math.max(3,Math.round(target.canvas.height*.015)));
    target.drawImage(strip,0,0,span*strip.width/width,strip.height,0,bandTop,span,trim);
    if (finish>0 && lyrics.length) {
      // Only allocate the final woven sampler when the outro lasts long
      // enough. Reverse alternating courses as on the working loom.
      const h = target.canvas.height;
      keepsake ??= songSampler(lyrics,yarn,pitch,width,h);
      const x = Math.round((width-keepsake.width)/2);
      const y = Math.round(.428*h-keepsake.height/2);
      const {row,head} = shuttleAt(finish*keepsake.height/pitch);
      const done = row*pitch;
      if (done) target.drawImage(keepsake,0,0,keepsake.width,done,x,y,keepsake.width,done);
      const tip = Math.round(head*keepsake.width);
      const left = row%2 ? tip : 0;
      const length = row%2 ? keepsake.width-tip : tip;
      if (done<keepsake.height && length) {
        target.drawImage(keepsake,left,done,length,pitch,x+left,y+done,length,pitch);
      }
    }
    target.restore();
  };
}

// Each phrase contributes to one course. Mirror the draft about the
// centre warp so even a very short song has a finished, symmetric motif.
function songSampler(lines,yarn,pitch,w,h) {
  const half = Math.max(1,Math.floor(w*.35/pitch));
  const rows = Math.max(1,Math.min(Math.floor(h*.34/pitch),Math.ceil(half*.72)));
  const cloth = surface((half*2+1)*pitch,rows*pitch);
  const ctx = cloth.getContext('2d');
  const courses = Array.from({length:rows},()=>({seed:0,chorus:false}));
  for (let i=0;i<Math.max(rows,lines.length);i++) {
    const phrase = lines[Math.floor(i*lines.length/Math.max(rows,lines.length))];
    const course = courses[Math.floor(i*rows/Math.max(rows,lines.length))];
    course.seed = (Math.imul(course.seed,31)+phrase.seed)>>>0;
    course.chorus ||= phrase.chorus;
  }
  const repeat = Math.max(4,Math.round(half/4));
  for (let y=0;y<rows;y++) {
    const {seed,chorus} = courses[y];
    const v = Math.abs(y-(rows-1)/2);
    const dye = chorus ? 2 : [1,1,4,3][seed%4];
    for (let x=-half;x<=half;x++) {
      const u = Math.abs(x);
      if (u+v*1.18>half) continue;
      const d = Math.abs(u%(2*repeat)-repeat)+Math.abs(v%(2*repeat)-repeat);
      const ring = Math.abs(d-repeat)/repeat;
      const tone = v>rows/2-2 ? 1 : ring<.16 ? dye : ring>.77 ? 2 :
        ring>.35 && ring<.52 ? 3 : (seed>>>(u%24))&1 ? 0 : -1;
      if (tone>=0) ctx.drawImage(yarn[tone][(x+y)&1],(x+half)*pitch,y*pitch);
    }
  }
  return cloth;
}

// Integrate picks over song time once. No state depends on how many frames
// were delivered, so a seek and uninterrupted playback reach the same row.
export function draftSong(lines, direction) {
  const sections = [{ ms:0, row:0, period:820, accent:1, shift:0 }];
  for (let i=0;i<lines.length;i++) {
    const line = lines[i];
    const prev = sections.at(-1);
    const ms = Math.max(prev.ms, Number(line.start ?? line.time) || 0);
    const cue = direction?.getLine(i);
    const energy = clamp(cue?.energy ?? .45);
    const period = (cue?.isLongSustain ? 1100 : 990) - 420*energy;
    const accent = cue?.sectionRole === 'chorus' ? 2 : 1+(i%4);
    sections.push({ ms, row:prev.row+(ms-prev.ms)/prev.period, period, accent,
      shift:cue?.pairSlot === 1 ? -1 : 1 });
  }
  function lookup(value,key) {
    let lo = 0, hi = sections.length;
    while (lo+1<hi) {
      const mid = (lo+hi)>>1;
      if (sections[mid][key]<=value) lo = mid;
      else hi = mid;
    }
    return sections[lo];
  }
  return {
    at(ms) {
      const cue = lookup(ms,'ms');
      return cue.row + (ms-cue.ms)/cue.period;
    },
    pick(row) { return lookup(row,'row'); },
  };
}

export function shuttleAt(position) {
  const row = Math.floor(position);
  const phase = position-row;
  const travel = clamp(phase/.84);
  const feed = ease(clamp((phase-.84)/.16));
  return { row, travel, feed, head:row%2 ? 1-travel : travel };
}

// The free edge follows a stepped bias. Each column has its own fell
// (last woven row). Moving the shuttle changes which warp is lifted.
export function createRoll(canvas, geometry, colors, draft, style) {
  const { width:w, height:h } = canvas;
  const { unit:u, depth, edge } = geometry;
  const ctx = canvas.getContext('2d');
  const plate = clothPlate(w,h,u,colors,style);
  // Bake the exposed warp into the plate. One blit now replaces a second
  // full-size canvas and a column-by-column rebuild on every tick. The
  // finished cloth is already under the first lyric at t=0.
  const back = plate.getContext('2d');
  const n = Math.ceil(w/u);
  const warp = [1,0,0,0,2,0,0,0,0,4,0,0,0,1,0,0,0,3,0,0,0,0,0,0];
  const yarn = colors.map(c=>[ribbon(u,c,false),ribbon(u,c,true),ribbon(u,c,true,true)]);
  const heights = [];
  for (let i=0;i<n;i++) {
    const x=i*u;
    const tone = warp[i%warp.length];
    heights.push(Math.round(edge(x)));
    back.save();
    back.translate(x,0);
    back.fillStyle = back.createPattern(yarn[tone][2],'repeat');
    back.fillRect(0,heights[i],u,h-heights[i]);
    back.restore();
  }
  const cache = new Map();
  function pick(number) {
    if (cache.has(number)) return cache.get(number);
    const cue = draft.pick(number);
    const tile = surface(w,u);
    const row = tile.getContext('2d');
    const accent = [1,cue.accent,3,4][Math.floor(number/4)%4];
    for (let i=0;i<n;i++) {
      const over = number%4===0 ? i%8===0 : warpOnTop(i+cue.shift,number);
      const color = over ? warp[i%warp.length] : number%4===0 ? accent : 0;
      row.drawImage(yarn[color][over ? 1 : 0],i*u,0);
    }
    cache.set(number,tile);
    if (cache.size>depth+3) cache.delete(cache.keys().next().value);
    return tile;
  }

  // Assemble the moving cloth in one flat strip, then map it to the
  // individual warp ends. The expensive textile textures stay cached.
  const band = surface(w,(depth+2)*u);
  const bandCtx = band.getContext('2d');
  let last = -1;
  return (ms, motion) => {
    const position = motion ? Math.max(0,draft.at(ms)) : depth+1;
    const state = shuttleAt(position);
    const feed = Math.round(u*state.feed);
    const tip = Math.round(w*state.head);
    const end = Math.min(depth,state.row);
    if (last!==state.row) {
      last = state.row;
      bandCtx.clearRect(0,0,w,band.height);
      for (let i=0;i<end;i++) bandCtx.drawImage(pick(state.row-end+i),0,i*u);
    }
    const x0 = state.row%2 ? tip : 0;
    const span = state.row%2 ? w-tip : tip;
    bandCtx.clearRect(0,end*u,w,u);
    if (span>0) bandCtx.drawImage(pick(state.row),x0,0,span,u,x0,end*u,span,u);
    ctx.drawImage(plate,0,0);
    for (let i=0;i<n;i++) {
      const x=i*u;
      const base=heights[i];
      const dy = end===depth ? feed : 0;
      ctx.drawImage(band,x,dy,u,(end+1)*u-dy,x,base,u,(end+1)*u-dy);
      const edgeY = base+(end+(x>=x0 && x<x0+span ? 1 : 0))*u-dy;
      ctx.fillStyle = '#32190e36';
      ctx.fillRect(x,edgeY,u,u*.23);
      ctx.fillStyle = '#32190e19';
      ctx.fillRect(x,edgeY+u*.23,u,u*.43);
    }
  };
}

// Two rounded, twisted plies meet at the bottom of each knitted V.
// Overlap adjacent rows slightly so no horizontal seams open up at 1x.
export function stitchPixels(pitch,rgb,backing=0) {
  const a = new Uint8ClampedArray(pitch*pitch*4);
  for (let j=0;j<pitch;j++) {
    const y = (j+.5)/pitch;
    for (let i=0;i<pitch;i++) {
      const x = (i+.5)/pitch-.5;
      const side = x<0 ? -1 : 1;
      const d = (Math.abs(x)-(.335-.263*y+.027*Math.sin(y*Math.PI)))/(.185+.08*Math.sin(y*Math.PI));
      const normal = Math.sqrt(Math.max(0,1-d*d));
      const arch = Math.sqrt(Math.max(0,1-(y-.42)**2*3));
      const twist = Math.sin((d*1.7+y*4.7)*Math.PI*2);
      const fibre = Math.cos((d*6+y*9)*Math.PI);
      const shade = .31+.53*normal+.32*arch-.24*side*d-.23*y+.07*twist+.06*fibre;
      const sheen = Math.pow(normal,4)*arch*(12+8*fibre);
      const k = (j*pitch+i)*4;
      const ink = clamp((1.19-Math.abs(d))*4);
      const under = (1-ink)*backing;
      const opacity = ink+under;
      if (!opacity) continue;
      for (let c=0;c<3;c++) a[k+c] = ((rgb[c]*shade+sheen)*ink+rgb[c]*under)/opacity;
      a[k+3] = rgb[3]*opacity;
    }
  }
  return a;
}

export function stitchTile(pitch,color) {
  const tile = surface(pitch,pitch);
  const ctx = tile.getContext('2d');
  ctx.putImageData(new ImageData(stitchPixels(pitch,yarnChannels(ctx,color)),pitch),0,0);
  return tile;
}

// Make one small, subtly uneven swatch. The courses in both colours
// align exactly; no need to issue a draw call for each loop of every glyph.
const _swatchCache = new Map();
function letteringSwatch(pitch,color) {
  const key = `${pitch}|${color}`;
  const hit = _swatchCache.get(key);
  if (hit) return hit;
  if (pitch===2) {
    const t = stitchTile(4,color);
    if (_swatchCache.size > 64) _swatchCache.clear();
    _swatchCache.set(key, t);
    return t;
  }
  const tile = stitchTile(Math.max(12,pitch*2),color);
  const repeat = 7;
  const patch = surface(repeat*pitch,repeat*pitch);
  const brush = patch.getContext('2d');
  for (let y=-1;y<=repeat;y++) {
    for (let x=-1;x<=repeat;x++) {
      const i = (x+repeat)%repeat, j = (y+repeat)%repeat;
      const u = (x-.05+.053*Math.sin(i*7+j))*pitch;
      const v = (y-.05+.044*Math.cos(j*5+i))*pitch;
      brush.drawImage(tile,u,v,pitch*1.10,pitch*1.18);
    }
  }
  if (_swatchCache.size > 64) _swatchCache.clear();
  _swatchCache.set(key, patch);
  return patch;
}

// Anchor fibres to the *shaped* contour. One set of paths serves both yarn
// colours so a passing highlight cannot make the fibres move.
export function yarnEdge(alpha,width,pitch) {
  if (pitch<3) return [];
  const rand=noise(width*37+pitch);
  const strands=[];
  const stride=width*4;
  for (let i=stride+7;i<alpha.length-stride-4;i+=4) {
    if (alpha[i]<128) continue;
    const dx=alpha[i-4]-alpha[i+4];
    const dy=alpha[i-stride]-alpha[i+stride];
    if (Math.abs(dx)+Math.abs(dy)<150 || rand()*pitch>2.6) continue;
    const x=(i>>2)%width, y=Math.floor(i/stride);
    const norm=Math.hypot(dx,dy);
    const nx=dx/norm, ny=dy/norm;
    // Shorten the pile inside counters and between close strokes.
    let room=0;
    for (let d=1;d<=pitch*2.5;d++) {
      const u=x+Math.round(nx*d), v=y+Math.round(ny*d);
      if (u<0 || u>=width || v<0 || v*stride>=alpha.length || alpha[v*stride+u*4+3]>=128) break;
      room=d;
    }
    if (room<2) continue;
    const kind=rand();
    const tail=kind<.013 && room>=pitch*2;
    const loop=!tail && kind<.16 && room>=pitch;
    const length=Math.min(room*.42,pitch*(loop ? .33+rand()*.32 : .18+rand()**2*.72));
    const lean=(rand()<.5 ? -1 : 1)*(.35+rand()*.88);
    const point=(out,along)=>[x+.5+nx*out-ny*along,y+.5+ny*out+nx*along];
    const root=point(-pitch*.24,0);
    if (tail) {
      // A short cut end can untwist into two finer strands. Keep the
      // curl running along the contour rather than straight out like a spike.
      const reach=room*(.59+rand()*.28);
      const bend=reach*lean;
      const end=point(reach*.72,bend);
      strands.push({kind:'tail',path:[...root,...point(reach,-bend*.35),
        ...point(reach*.42,bend*.67),...end]});
      for (const split of [-1,1]) strands.push({kind:'fuzz',path:[...end,
        ...point(reach*.78,bend*1.1),...point(reach*(.8+split*.13),bend*1.18),
        ...point(reach*(.78+split*.17),bend*1.3)]});
      continue;
    }
    const side=length*lean;
    const path=loop ?
      [...root,...point(length*1.4,-side*.4),...point(length*1.45,side*1.65),...point(-pitch*.13,side*1.35)] :
      [...root,...point(length*.68,-side*.38),...point(length*(.45+rand()),side*.53),...point(length*.83,side)];
    strands.push({path,kind:loop ? 'loop' : 'fuzz'});
  }
  return strands;
}

function fringePaths(alpha,width,pitch) {
  const paths={fuzz:new Path2D(),loop:new Path2D(),tail:new Path2D()};
  if (pitch<3) return paths;
  const stride=width*4;
  const maxD=pitch*2.5;
  const rand=noise(width*37+pitch);
  for (let i=stride+7;i<alpha.length-stride-4;i+=4) {
    if (alpha[i]<128) continue;
    const dx=alpha[i-4]-alpha[i+4];
    const dy=alpha[i-stride]-alpha[i+stride];
    if (Math.abs(dx)+Math.abs(dy)<150 || rand()*pitch>2.6) continue;
    const x=(i>>2)%width, y=((i/stride)|0);
    const norm=Math.sqrt(dx*dx+dy*dy);
    const nx=dx/norm, ny=dy/norm;
    let room=0;
    for (let d=1;d<=maxD;d++) {
      const u=x+Math.round(nx*d), v=y+Math.round(ny*d);
      if (u<0 || u>=width || v<0 || v*stride>=alpha.length || alpha[v*stride+u*4+3]>=128) break;
      room=d;
    }
    if (room<2) continue;
    const kind=rand();
    const tail=kind<.013 && room>=pitch*2;
    const loop=!tail && kind<.16 && room>=pitch;
    const length=Math.min(room*.42,pitch*(loop ? .33+rand()*.32 : .18+rand()**2*.72));
    const lean=(rand()<.5 ? -1 : 1)*(.35+rand()*.88);
    const r0=-pitch*.24;
    const rx=x+.5+nx*r0, ry=y+.5+ny*r0;
    if (tail) {
      const reach=room*(.59+rand()*.28);
      const bend=reach*lean;
      const eOut=reach*.72;
      const ex=x+.5+nx*eOut-ny*bend, ey=y+.5+ny*eOut+nx*bend;
      const tp=paths.tail;
      tp.moveTo(rx,ry);
      tp.bezierCurveTo(
        x+.5+nx*reach+ny*bend*.35, y+.5+ny*reach-nx*bend*.35,
        x+.5+nx*reach*.42-ny*bend*.67, y+.5+ny*reach*.42+nx*bend*.67,
        ex, ey
      );
      const fp=paths.fuzz;
      for (const split of [-1,1]) {
        const b1=bend*1.1, b2=bend*1.18, b3=bend*1.3;
        const o2=reach*(.8+split*.13), o3=reach*(.78+split*.17);
        fp.moveTo(ex,ey);
        fp.bezierCurveTo(
          x+.5+nx*reach*.78-ny*b1, y+.5+ny*reach*.78+nx*b1,
          x+.5+nx*o2-ny*b2, y+.5+ny*o2+nx*b2,
          x+.5+nx*o3-ny*b3, y+.5+ny*o3+nx*b3
        );
      }
      continue;
    }
    const side=length*lean;
    if (loop) {
      paths.loop.moveTo(rx,ry);
      paths.loop.bezierCurveTo(
        x+.5+nx*length*1.4+ny*side*.4, y+.5+ny*length*1.4-nx*side*.4,
        x+.5+nx*length*1.45-ny*side*1.65, y+.5+ny*length*1.45+nx*side*1.65,
        x+.5-nx*pitch*.13-ny*side*1.35, y+.5-ny*pitch*.13+nx*side*1.35
      );
    } else {
      const midOut=length*(.45+rand());
      paths.fuzz.moveTo(rx,ry);
      paths.fuzz.bezierCurveTo(
        x+.5+nx*length*.68+ny*side*.38, y+.5+ny*length*.68-nx*side*.38,
        x+.5+nx*midOut-ny*side*.53, y+.5+ny*midOut+nx*side*.53,
        x+.5+nx*length*.83-ny*side, y+.5+ny*length*.83+nx*side
      );
    }
  }
  return paths;
}

function sewEdge(ctx,paths,color,pitch) {
  ctx.save();
  ctx.globalCompositeOperation='source-over';
  ctx.lineCap='round';
  ctx.strokeStyle=color;
  ctx.globalAlpha=.51;
  ctx.lineWidth=Math.max(.56,pitch*.09);
  ctx.stroke(paths.fuzz);
  ctx.globalAlpha=.82;
  ctx.lineWidth=pitch*.23;
  ctx.stroke(paths.tail);
  ctx.lineWidth=pitch*.27;
  ctx.stroke(paths.loop);
  ctx.translate(-pitch*.035,-pitch*.06);
  ctx.strokeStyle='#ffefd7';
  ctx.globalAlpha=.36;
  ctx.lineWidth=pitch*.075;
  ctx.stroke(paths.loop);
  ctx.stroke(paths.tail);
  ctx.restore();
}

// Sample the whole shaped line, preserving ligatures and joining scripts.
// Small glyphs retain the antialiased outline when a full stitch would
// bridge adjoining strokes. Only two cached strips are needed per line.
export function knitLine(font, text, rtl, width, px, colors, spacing, emotionSpans = null) {
  const pitch = Math.max(1, Math.round(px/20));
  const cols = Math.ceil((width + px*.55)/pitch);
  const rows = Math.ceil(px*1.65/pitch);
  const mask = document.createElement('canvas');
  mask.width = cols*pitch;
  mask.height = rows*pitch;
  const m = mask.getContext('2d', { willReadFrequently:true });
  m.font = font;
  m.letterSpacing = spacing || '0px';
  m.textAlign = 'center';
  m.textBaseline = 'middle';
  m.direction = rtl ? 'rtl' : 'ltr';
  m.fillText(text,mask.width/2,mask.height/2);
  const alpha = m.getImageData(0,0,mask.width,mask.height).data;
  // Reuse the coverage samples for the working yarn. No pixel reads during playback.
  const loops = new Uint8Array(cols*rows);
  const textLeft = (mask.width - width) / 2;
  const layers = colors.map((color, layerIdx) => {
    const canvas = document.createElement('canvas');
    canvas.width = mask.width;
    canvas.height = mask.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(mask,0,0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = color;
    ctx.globalAlpha = 1;
    ctx.fillRect(0,0,mask.width,mask.height);
    if (pitch>=2) {
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = ctx.createPattern(letteringSwatch(pitch,color),'repeat');
      ctx.globalAlpha = pitch===2 ? .56 : .98;
      ctx.fillRect(0,0,mask.width,mask.height);
    }
    if (layerIdx === 1 && Array.isArray(emotionSpans) && emotionSpans.length) {
      for (const span of emotionSpans) {
        const sx = Math.max(0, Math.floor(textLeft + span.x0 - pitch * .5));
        const ex = Math.min(mask.width, Math.ceil(textLeft + span.x1 + pitch * .5));
        if (ex <= sx) continue;
        ctx.save();
        ctx.beginPath();
        ctx.rect(sx, 0, ex - sx, mask.height);
        ctx.clip();
        ctx.globalCompositeOperation = 'source-atop';
        ctx.globalAlpha = 1;
        ctx.fillStyle = span.color;
        ctx.fillRect(sx, 0, ex - sx, mask.height);
        if (pitch >= 2) {
          ctx.fillStyle = ctx.createPattern(letteringSwatch(pitch, span.color), 'repeat');
          ctx.globalAlpha = pitch === 2 ? .56 : .98;
          ctx.fillRect(sx, 0, ex - sx, mask.height);
        }
        ctx.restore();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    return {canvas,ctx};
  });
  if (pitch >= 2) {
    for (let y=0;y<mask.height;y+=pitch) {
      for (let x=0;x<mask.width;x+=pitch) {
        let sum = 0;
        for (let dy=0;dy<pitch;dy++) {
          let i = ((y+dy)*mask.width+x)*4+3;
          for (let dx=0;dx<pitch;dx++,i+=4) sum += alpha[i];
        }
        const cover = sum / (255*pitch*pitch);
        if (cover < .15) continue;
        loops[y/pitch*cols+x/pitch] = Math.round(cover*255);
      }
    }
  }
  // Leave the outer ply of each stitch exposed, then add loose fibres
  // after trimming so their tips aren't cut by the font outline.
  const fringe = pitch>2 ? fringePaths(alpha,mask.width,pitch) : null;
  m.strokeStyle = '#000';
  m.lineWidth = fringe ? pitch*.29 : .5;
  m.strokeText(text,mask.width/2,mask.height/2);
  const stitches = layers.map(({canvas,ctx},i) => {
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(mask,0,0);
    if (fringe) sewEdge(ctx,fringe,colors[i],pitch);
    const relief = surface(canvas.width,canvas.height);
    const dst = relief.getContext('2d');
    dst.shadowColor = '#220e0699';
    dst.shadowBlur = px*.029;
    dst.shadowOffsetX = px*.009;
    dst.shadowOffsetY = px*.023;
    dst.drawImage(canvas,0,0);
    dst.shadowColor = 'transparent';
    dst.globalCompositeOperation = 'destination-over';
    dst.globalAlpha = .45;
    dst.drawImage(canvas,0,Math.round(px*.012));
    return relief;
  });
  return {stitches,loops,cols,rows,pitch};
}
