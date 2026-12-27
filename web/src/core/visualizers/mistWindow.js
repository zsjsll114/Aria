// Scenic layers repeat horizontally. All movement is evaluated against the
// media clock so pausing, seeking and changing playback speed stay coherent.
export function pane(w,h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1,Math.round(w));
  c.height = Math.max(1,Math.round(h));
  return c;
}

function random(seed) {
  return ()=>{
    seed = (Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  };
}
const palettes = {
  city:['#020819','#103456','#cb856d','#061322','#ff9b45','#63dbff','#ff3926'],
  lake:['#213e50','#649597','#efd6ab','#13353e','#ffe0a6','#a6e8df','#ff9869'],
  bay:['#241e40','#996078','#ffad79','#1d1d39','#ffba64','#b9c5fa','#ff7162'],
};
const tau = Math.PI*2;
const fract = x=>x-Math.floor(x);

function glow(ctx,x,y,r,color,power,disc=false) {
  const g = ctx.createRadialGradient(x,y,0,x,y,r);
  for (const [at,a] of disc ? [[0,'cf'],[.68,'bc'],[.82,'ff'],[1,'00']] :
    [[0,'ff'],[.16,'89'],[.53,'2c'],[1,'00']]) g.addColorStop(at,color+a);
  ctx.fillStyle = g;
  ctx.globalAlpha = power;
  ctx.fillRect(x-r,y-r,r*2,r*2);
  ctx.globalAlpha = 1;
}

function outside(h,scene,low) {
  const w = h*3, base = pane(w,h), c = base.getContext('2d');
  const [sky,mid,sunset,dark,amber,ice,red] = palettes[scene];
  const rand = random(823);
  const horizon = h*.675;
  const g = c.createLinearGradient(0,0,0,horizon);
  g.addColorStop(0,sky);
  g.addColorStop(.58,mid);
  g.addColorStop(1,sunset);
  c.fillStyle = g;
  c.fillRect(0,0,w,h);
  if (scene!=='city') {
    const x = w*.245, y = h*.255;
    glow(c,x,y,h*.27,amber,.9);
    c.fillStyle = '#fff2c6';
    c.beginPath(); c.arc(x,y,h*.052,0,tau); c.fill();
  }
  for (let i=0;i<80;i++) {
    c.save();
    c.scale(1,.14);
    glow(c,rand()*w,rand()*h*4,h*(.05+rand()*.5),i%3 ? sky : sunset,.19);
    c.restore();
  }
  for (let layer=0;layer<3;layer++) {
    c.fillStyle = dark;
    c.globalAlpha = .21+layer*.13;
    c.beginPath();
    c.moveTo(0,horizon);
    let jitter = 0;
    for (let i=0;i<=600;i++) {
      const p = i*tau/600;
      jitter = .93*jitter+.007*(rand()-.5);
      const y = .49+layer*.065+.065*Math.sin(p*2+layer)+.047*Math.cos(p*4+layer)+.025*Math.sin(11*p)+jitter;
      c.lineTo(i*w/600,y*h);
    }
    c.lineTo(w,horizon); c.fill();
  }
  c.globalAlpha = 1;
  for (let level=0;level<3;level++) {
    let x = 0;
    while (x<w) {
      const width = h*(.023+rand()*.068);
      const height = h*((scene==='city' ? .42 : scene==='bay' ? .13 : .041)*
        (.2+rand()**2)*(.7+.25*Math.cos(6*tau*x/w))/(level*.42+1)+.018);
      const top = horizon-height;
      c.fillStyle = dark;
      c.globalAlpha = .56+level*.2;
      if (scene==='lake') {
        c.beginPath();
        c.moveTo(x,top); c.lineTo(x-width*.32,horizon); c.lineTo(x+width*.32,horizon); c.fill();
        x+=width*.27;
        continue;
      }
      c.fillRect(x,top,width,height+2);
      c.fillRect(x+width*.24,top-h*.012,width*.62,h*.016);
      const tint = rand()>.44 ? ice : amber;
      if (height>h*.22) {
        c.fillRect(x+width*.5,top-h*.06,1,h*.06);
        glow(c,x+width*.5,top-h*.06,h*.009,red,1,true);
        c.fillStyle = tint;
        c.fillRect(x+width*.04,top,width*.025,height);
      }
      for (let j=top+4;j<horizon;j+=h*.015) {
        for (let k=x+2;k<x+width-2;k+=h*.01) {
          if (rand()>.4) continue;
          c.globalAlpha = .28+rand()*.65;
          c.fillStyle = rand()<.83 ? tint : '#fff7e1';
          c.fillRect(k,j,h*.006,h*.005);
        }
      }
      x+=width*(.76+rand()*.58);
    }
  }
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'lighter';
  for (let i=0;i<(scene==='city' ? 470 : 94);i++) {
    const x = rand()*w, y = horizon-rand()**3*h*(scene==='city' ? .17 : .018);
    const color = [amber,ice,red,amber,'#fff5cd'][i%5];
    const radius = (.0015+rand()**3*.012)*h;
    glow(c,x,y,radius*6,color,.37);
    glow(c,x,y,radius,color,.83,true);
  }
  c.globalCompositeOperation = 'source-over';
  // Ripples stretch a slightly different scanline of the skyline on every row.
  for (let y=Math.ceil(horizon);y<h;y++) {
    const d = y-horizon;
    const wave = rand()*(.028*h+d*.12);
    c.drawImage(base,0,horizon-wave-d*.22,w,1,Math.sin(y*13)*d*.08,y,w,1);
  }
  c.fillStyle = dark+'77';
  c.fillRect(0,horizon,w,h-horizon);
  const soft = pane(w,h), out = soft.getContext('2d');
  out.filter = 'blur('+h*(low ? .004 : .0035)+'px)';
  for (const x of [-w,0,w]) out.drawImage(base,x,0);
  return soft;
}

function roadside(h,colors,scene) {
  const w = h*3, el = pane(w,h), c = el.getContext('2d');
  const rand = random(7248);
  const dark = colors[3];
  c.fillStyle = dark+'df';
  c.fillRect(0,h*.893,w,h*.108);
  for (let i=0;i<24;i++) c.fillRect(i*w/24,h*.805,h*.019,h*.09);
  c.fillRect(0,h*.795,w,h*.022);
  c.fillStyle = colors[4]+'80';
  c.fillRect(0,h*.793,w,h*.004);
  for (let j=0;j<(scene==='lake' ? 0 : 4);j++) {
    const x = (.14+j*.75)*h;
    c.fillStyle = dark+'ed';
    c.fillRect(x,h*.15,h*.012,h*.8);
    c.beginPath(); c.moveTo(x,h*.16); c.lineTo(x+h*.14,h*.114);
    c.strokeStyle = dark; c.lineWidth = h*.012; c.stroke();
    glow(c,x+h*.14,h*.12,h*.193,colors[4],.9);
    glow(c,x+h*.14,h*.12,h*.029,'#fff3c7',.98,true);
    c.strokeStyle = dark+'b0'; c.lineWidth = h*.004;
    c.beginPath(); c.moveTo(x-.75*h,h*.13);
    c.quadraticCurveTo(x-.42*h,h*.245,x,h*.13); c.stroke();
  }
  c.globalCompositeOperation = 'lighter';
  for(let i=0;i<(scene==='lake' ? 8 : 90);i++) {
    const x = rand()*w,y = h*(.68+rand()*.2);
    const r = h*(.006+rand()**3*.055);
    const color = colors[4+i%3];
    glow(c,x,y,r*3.8,color,.24);
    glow(c,x,y,r,color,.65,true);
  }
  const soft = pane(w,h), out = soft.getContext('2d');
  out.filter = 'blur('+h*.009+'px)';
  out.drawImage(el,0,0);
  return soft;
}

// A few close lights in a different focal plane from the distant windows.
// Bake the lens blur and halation once, then move the whole strip.
function nearLights(h,colors,scene) {
  const strip=pane(3*h,h), c=strip.getContext('2d');
  const rand=random(341);
  c.globalCompositeOperation='lighter';
  for (let i=0;i<9;i++) {
    const x=(i+.5)*h/3;
    const y=h*(scene==='lake' ? .71 : .2+rand()*.52);
    const color=colors[[4,5,4,6][i%4]];
    const r=h*(scene==='lake' ? .009 : .018+.048*rand());
    glow(c,x,y,r*4.5,color,.46);
    glow(c,x,y,r,color,.66,true);
    glow(c,x+r*.16,y+r*.09,r*.75,'#ffe6bc',.24,true);
    for (let j=0;j<6;j++) {
      glow(c,x+(rand()-.5)*h*.28,y+(rand()-.5)*h*.22,r*(.12+rand()*.47),color,.42,true);
    }
  }
  const soft=pane(3*h,h), out=soft.getContext('2d');
  out.filter='blur('+h*.006+'px)';
  out.drawImage(strip,0,0);
  return soft;
}

// Soft, uneven patches of condensation. A low-resolution matte is enough
// for the slow variations in density. Fine grain stays fixed on the pane.
function vapor(scene) {
  const w=480,h=224, el=pane(w,h), c=el.getContext('2d');
  const rand=random(73);
  const tint=scene==='bay' ? [247,201,184] : scene==='lake' ? [207,228,216] : [161,201,213];
  const pixels=c.createImageData(w,h);
  const grid=Float32Array.from({length:128*128},()=>rand()-.5);
  const noise=(x,y)=>{
    const k=Math.floor(x)+128*Math.floor(y);
    const a=fract(x),b=fract(y);
    return (grid[k]*(1-a)+grid[k+1]*a)*(1-b)+(grid[k+128]*(1-a)+grid[k+129]*a)*b;
  };
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const i=(y*w+x)*4;
    const cloud=noise(x/47,y/39)*.17+noise(x/18,y/15)*.085+noise(x/5,y/6)*.045;
    const d=Math.hypot((x/w-.5)*2.04,(y/h-.48)*1.96)+cloud;
    const f=Math.min(1,Math.max(0,(1-d)*1.65));
    const a=f*f*(3-2*f);
    for (let k=0;k<3;k++) pixels.data[i+k]=tint[k]+cloud*94;
    pixels.data[i+3]=a*(192+cloud*155);
  }
  c.putImageData(pixels,0,0);
  return el;
}

// Light bends through a convex bead: an inverted strip of sky, dark
// meniscus, bright lower rim and a small specular point near the top.
function bead(color,variant) {
  const c = pane(72,86), ctx = c.getContext('2d');
  ctx.translate(36,43);
  ctx.rotate((variant-1)*.19);
  ctx.beginPath();
  ctx.moveTo(0,-30);
  ctx.bezierCurveTo(14,-31,28,-10,27,6);
  ctx.bezierCurveTo(26,35,-21,40,-26,9);
  ctx.bezierCurveTo(-29,-9,-15,-30,0,-30);
  ctx.closePath();
  ctx.shadowBlur = 5; ctx.shadowOffsetY = 3; ctx.shadowColor = '#01111eb0';
  const g = ctx.createLinearGradient(0,-30,6,30);
  for (const [at,tint] of [[0,'#030e18ec'],[.25,'#061929aa'],[.55,'#0b222d35'],
    [.78,color+'8a'],[.93,'#d5f8ffb9'],[1,'#020b18d0']]) g.addColorStop(at,tint);
  ctx.fillStyle=g; ctx.fill();
  ctx.shadowColor='transparent';
  ctx.strokeStyle='#020c157a'; ctx.lineWidth=2.2; ctx.stroke();
  ctx.clip();
  glow(ctx,-10,-16,7,'#edffff',.9);
  glow(ctx,6,15,8,color,.75,true);
  return c;
}

export function beadOpacity(x,y) {
  // Reserve a calm area for writing, feathered into the window edges.
  const d=Math.hypot((x-.5)/.51,(y-.44)/.42);
  const edge=Math.max(0,Math.min(1,(d-.55)*2));
  return .14+.86*edge*edge*(3-2*edge);
}

// Running drops stick briefly and then slip. Both harmonics together
// have slope < 1, so a drop never climbs the window. The cycle joins
// outside the glass, after the narrow end of its wake has left the frame.
export function dropY(phase,offset=0) {
  const t=fract(phase);
  const slip=(n,angle)=>(Math.sin(t*tau*n+angle)-Math.sin(angle))/(tau*n);
  return -.08+1.31*(t-.73*slip(3,offset)-.23*slip(7,offset*1.7));
}

function runnels(w,h,sprites,low) {
  const rand=random(421);
  const count=Math.min(28,Math.round((low ? 6 : 13)*w/h)+5);
  const size=Math.min(w,h);
  // Bake all the little channels into one narrow atlas. Each drop reveals
  // only the section immediately above its head, with no per-frame paths.
  const lane=Math.ceil(size*.052+h*.035+3);
  const scale=Math.min(1,(low ? 300 : 650)/h,1600/(lane*count));
  const strip=pane(lane*count*scale,h*scale), ink=strip.getContext('2d');
  const stride=strip.width/count;
  ink.scale(stride/lane,strip.height/h);
  const tracks=Array.from({length:count},(_,i)=>{
    const x=w*(i+.11+.78*rand())/count;
    const d=size*(.014+.017*rand());
    const bend=tau*rand();
    const tilt=(rand()-.5)*.035*h;
    const path=y=>tilt*(y-.5)+d*(.41*Math.sin(y*18+bend)+.18*Math.cos(y*44+bend));
    const sprite=sprites[i%3];
    ink.save();
    ink.translate(lane*(i+.5),0);
    ink.beginPath();
    for (let j=0;j<=90;j++) ink.lineTo(path(j/90),h*j/90);
    ink.strokeStyle='#0723332e';
    ink.lineWidth=d*.31;
    ink.stroke();
    ink.translate(d*.15,0);
    ink.lineWidth=Math.max(.65,d*.06);
    ink.strokeStyle='#d9faff48';
    ink.stroke();
    ink.globalAlpha=.52;
    for (let p=.015;p<1;p+=.043) ink.drawImage(sprite,path(p)-d*.27,p*h,d*.26,d*.32);
    ink.restore();
    return {i,x,path,d,bend,period:7+rand()*12,phase:rand(),tail:.052+.096*rand(),sprite};
  });
  return (ctx,t,rain)=>{
    ctx.save();
    for (const {i,x,path,d,bend,period,phase,tail,sprite} of tracks) {
      const y=dropY(phase+t/period,bend);
      if (y<-.04 || y>1.02+tail) continue;
      const at=x+path(y);
      const alpha=beadOpacity(at/w,y)*rain;
      if (alpha<.035) continue;
      ctx.globalAlpha=alpha;
      const a=Math.max(0,y-tail), b=Math.min(1,y);
      if (b>a) ctx.drawImage(strip,i*stride,a*strip.height,stride,(b-a)*strip.height,
        x-lane*.5,a*h,lane,(b-a)*h);
      ctx.drawImage(sprite,at-d*.5,y*h-d*.71,d,d*1.42);
    }
    ctx.restore();
  };
}

export function makeWindow(w,h,mode,low) {
  const scene = Object.hasOwn(palettes,mode) ? mode : 'city';
  const colors = palettes[scene];
  const height = Math.min(low ? 420 : 800,h);
  const city = outside(height,scene,low);
  const lights = roadside(height,colors,scene);
  const near=nearLights(Math.min(height,480),colors,scene);
  const fogBank=vapor(scene);
  const rand = random(382);
  const sprites = [colors[5],colors[4],'#d4f5fd'].map(bead);
  const flowing=runnels(w,h,sprites,low);
  const glass = pane(w,h), c = glass.getContext('2d');
  const vignette = c.createRadialGradient(w*.47,h*.43,h*.04,w*.47,h*.43,Math.hypot(w,h)*.59);
  vignette.addColorStop(0,'#05202d36'); vignette.addColorStop(.64,'#07152119'); vignette.addColorStop(1,'#020a17ac');
  c.fillStyle = vignette; c.fillRect(0,0,w,h);
  const s = Math.min(h,w);
  const grain=pane(160,160), grainCtx=grain.getContext('2d');
  const pixels=grainCtx.createImageData(160,160);
  const noise=random(867);
  for (let i=0;i<pixels.data.length;i+=4) {
    pixels.data.fill(noise()>.5 ? 255 : 0,i,i+3);
    pixels.data[i+3]=noise()*14;
  }
  grainCtx.putImageData(pixels,0,0);
  c.fillStyle=c.createPattern(grain,'repeat');
  c.fillRect(0,0,w,h);
  const beads = pane(w,h), ink = beads.getContext('2d');
  for (let i=0;i<Math.min(7000,1950*w/h);i++) {
    const x=rand()*w,y=rand()*h;
    const d = (.0016+.019*rand()**7)*s;
    ink.globalAlpha = (.4+rand()*.45)*beadOpacity(x/w,y/h);
    ink.drawImage(sprites[i%3],x,y,d,d*(.86+rand()*.45));
  }
  const layer = (ctx,img,offset)=>{
    const width = 3*h;
    for (let x=-fract(offset)*width;x<w;x+=width) ctx.drawImage(img,x,0,width+.5,h);
  };
  return (ctx,t,settings,clear,focus=0)=>{
    const travel = settings.mistTravel===false ? 0 : t;
    ctx.fillStyle = colors[0];
    ctx.fillRect(0,0,w,h);
    layer(ctx,city,travel/138);
    layer(ctx,lights,travel/21);
    ctx.save();
    ctx.globalCompositeOperation='screen';
    layer(ctx,near,travel/15);
    ctx.restore();
    const rain = Math.max(0,Math.min(1.5,Number(settings.mistRain ?? 1)));
    const wet = rain>0 && settings.mistDrops!==false;
    const fog = (target,writing=[])=>{
      const pan=focus*Math.min(.152,w/h*.095);
      target.drawImage(fogBank,w*(pan-.26),-h*.025,w*1.52,h*1.03);
      // A second, diffuse breath of vapor follows the handwriting. Keep
      // bright headlamps out of the counters without a hard subtitle panel.
      for (const page of writing) {
        if (page.bloom<.03) continue;
        const width=Math.max(w*.72,page.wide*1.92);
        const height=Math.max(h*.32,page.depth*2.8);
        target.globalAlpha=page.bloom*.52;
        target.drawImage(fogBank,page.x-width*.5,page.base-height*.48,width,height);
      }
      target.globalAlpha=1;
      target.drawImage(glass,0,0);
      if (!wet) return;
      target.globalAlpha = Math.min(1,rain/1.5);
      target.drawImage(beads,0,0);
      target.globalAlpha = 1;
      flowing(target,t,Math.min(1,rain*.86));
    };
    if (clear) clear(fog);
    else fog(ctx);
  };
}
