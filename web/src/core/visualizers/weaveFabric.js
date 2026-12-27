// Small repeatable pieces of yarn. The same light comes from the upper left
// on the cloth, the lettering and the unfinished edge.
export function surface(w,h) {
  const el = document.createElement('canvas');
  el.width = Math.max(1,Math.round(w));
  el.height = Math.max(1,Math.round(h));
  return el;
}

export function noise(seed) {
  return () => {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
    return seed/4294967296;
  };
}

// Canvas normalises opaque CSS colours to #rrggbb. Derive the thread
// channels from that value: reading a separate GPU tile for every colour
// stalls the first painted frame of every new lyric. Keep CSS alpha and
// wide-gamut custom highlights on the native fallback path.
export function yarnChannels(ctx,color) {
  ctx.fillStyle = color;
  const value = ctx.fillStyle;
  if (typeof value==='string' && /^#[0-9a-f]{6}$/i.test(value)) {
    const rgb = Number.parseInt(value.slice(1),16);
    return [rgb>>16,(rgb>>8)&255,rgb&255,255];
  }
  ctx.fillRect(0,0,1,1);
  return ctx.getImageData(0,0,1,1).data;
}

// A bunched cotton ribbon with lengthwise fibres, contact shadows and twist.
export function ribbon(u,color,vertical,open=false) {
  const tile = surface(u,u);
  const ctx = tile.getContext('2d');
  const rgb = yarnChannels(ctx,color);
  const pixels = ctx.createImageData(u,u);
  const a = pixels.data;
  const rng = noise(720);
  for (let y=0;y<u;y++) {
    const along = (y+.5)/u;
    for (let x=0;x<u;x++) {
      const across = (x+.5)/u;
      const s = (across-.5)*2;
      const fibre = Math.sin(6.283*(x*.36+Math.sin(along*6.283)*.15));
      const crest = Math.sqrt(Math.max(0,1-s*s));
      const end = open ? 1 : 1-.31*Math.abs(2*along-1)**3;
      const k = end*(.64+.43*crest-.10*s+.067*fibre+(rng()-.5)*.16);
      const at = 4*(vertical ? y*u+x : x*u+y);
      for (let c=0;c<3;c++) a[at+c] = rgb[c]*k + crest*5;
      a[at+3] = rgb[3];
    }
  }
  ctx.putImageData(pixels,0,0);
  return tile;
}

function linenTile(u,color,dark) {
  const p = Math.max(3, Math.round(u*.35));
  const n = 24;
  const tile = surface(p*n,p*n);
  const ctx = tile.getContext('2d');
  const warp = ribbon(p,color,true);
  const weft = ribbon(p,color,false);
  const rng = noise(888);
  ctx.fillStyle = dark ? '#141727' : '#826b58';
  ctx.fillRect(0,0,tile.width,tile.height);
  for (let j=0;j<n;j++) {
    for (let i=0;i<n;i++) {
      ctx.globalAlpha = .8+.2*rng();
      ctx.drawImage((i+j)%2 ? warp : weft,i*p,j*p);
    }
  }
  ctx.globalAlpha = dark ? .30 : .32;
  ctx.fillStyle = color;
  ctx.fillRect(0,0,tile.width,tile.height);
  ctx.globalAlpha = 1;
  // The short loose fibres are baked into the tile, never redrawn per tick.
  // Scale the visible fibres with tile area. Otherwise the same 1800
  // light streaks turn into white noise at phone-sized pitches.
  for (let i=0;i<tile.width*tile.height*.024;i++) {
    const x = rng()*tile.width, y = rng()*tile.height;
    ctx.strokeStyle = i%3 ? (dark ? '#fff8da25' : '#fff8da55') : '#26130a2c';
    ctx.lineWidth = rng()*.75+.2;
    ctx.beginPath();
    ctx.moveTo(x,y);
    ctx.quadraticCurveTo(x+p*rng(),y-p*rng(),x+2*p*(rng()-.5),y+p);
    ctx.stroke();
  }
  return tile;
}

// Static fabric behind the lyrics. Broken diagonal edges leave a large,
// quiet area for translation without a boxed subtitle panel.
export function clothPlate(w,h,u,colors,style) {
  const sheet = surface(w,h);
  const ctx = sheet.getContext('2d');
  const dark = style==='indigo';
  ctx.fillStyle = ctx.createPattern(linenTile(u,colors[0],dark),'repeat');
  ctx.fillRect(0,0,w,h);
  const step = Math.max(3,Math.round(u*.48));
  const rng = noise(37);
  const dyes = colors.map(c=>[ribbon(step,c,false),ribbon(step,c,true)]);
  // Project the chart on a continuous selvedge. Dense rows gather at
  // the corners and taper into the plain weave, clear of the lyric block.
  const flip = style==='reverse' || dark;
  const calm = style==='credit';
  const field = style==='field';
  const palette = dark ? [0,0,3,2,3,0,1,0] : [0,1,3,0,2,0,4,1];
  const repeat = calm ? 14 : dark ? 26 : 20;
  const triangle = n => Math.abs(n%repeat-repeat/2);
  for (let x=0;x<w;x+=step) {
    const i = Math.floor(x/step);
    const f = flip ? 1-x/w : x/w;
    for (let y=0;y<h;y+=step) {
      const j = Math.floor(y/step);
      const v = y/h;
      const top = dark ? .068+.25*(1-f)**6 : .062+.325*(1-f)**6;
      const hem = .12+.18*(1-f)**10;
      const dist = Math.max(top-v,hem+v-1) + .012*Math.sin(17*f);
      const border = f<.026+.011*Math.sin(v*13);
      if (!border && dist<=0) continue;
      const diamond = triangle(i)+triangle(j);
      const stripe = Math.floor(Math.abs(i+triangle(j)))%repeat;
      const over = (i+j)%2;
      let dye = 0;
      if (calm) {
        if (stripe<2) dye=1;
        else if (diamond===5 || diamond===9) dye=3;
      } else if (dark) {
        const d = Math.abs(diamond-13);
        dye = d<=2 ? 3 : d===5 ? 2 : d>9 ? 1 : 0;
        if (stripe===1 || stripe===2) dye=4;
      } else if (field) {
        const d = Math.abs(diamond-10);
        dye = d<2 ? 4 : d>7 ? 2 : d===3 ? 3 : 0;
        if (stripe===4) dye=1;
      } else {
        const d = Math.abs(diamond-10);
        dye = d<=1 ? 1 : d===4 ? 3 : d>=8 ? 2 : 0;
        if (stripe<=2) dye=2;
        if (stripe===4) dye=4;
      }
      if (border && dist<0) dye = palette[(i+Math.floor(j/4))%8];
      if (!dye) continue;
      const strength = border ? .82 : Math.min(1,dist*32);
      ctx.globalAlpha = strength*(calm ? .68 : .95)*(.86+.14*rng());
      ctx.drawImage(dyes[dye][over],x,y);
    }
  }
  ctx.globalAlpha = 1;
  // A broad pool of unpatterned thread softens the nap behind letters.
  // Its falloff is elliptic rather than a rectangular subtitle backing.
  ctx.save();
  ctx.scale(w,h);
  const centre = ctx.createRadialGradient(.5,.395,.07,.5,.395,.51);
  centre.addColorStop(0,colors[0]+(dark ? '92' : 'a5'));
  centre.addColorStop(.69,colors[0]+'78');
  centre.addColorStop(1,colors[0]+'00');
  ctx.fillStyle = centre;
  ctx.fillRect(0,0,1,1);
  ctx.restore();
  const light = ctx.createLinearGradient(0,0,w,h);
  for (const [at,c] of [[0,'#41210d47'],[.22,'#ffedc41c'],[.29,'#75461c15'],
    [.44,'#fff9d62e'],[.67,'#a56e340b'],[.77,'#fff7dc23'],[1,'#4c260950']]) light.addColorStop(at,c);
  ctx.globalAlpha = dark ? .29 : .75;
  ctx.fillStyle = light;
  ctx.fillRect(0,0,w,h);
  // Shallow folds in the linen at the selvedge. Several narrow highlights
  // fall away into the same soft occlusion as the stitches.
  for (const [cx,cy,angle,radius] of [[.92,.02,-.46,.68],[.76,.19,-.51,.42],
    [.12,.96,-.27,.62],[.04,.60,-.9,.26]]) {
    ctx.save();
    ctx.translate(cx*w,cy*h);
    ctx.rotate(angle);
    ctx.scale(radius*w,radius*h*.22);
    for (const [dy,ink] of [[.25,'#532c1444'],[-.26,'#fff0c564']]) {
      const gradient = ctx.createRadialGradient(0,dy,0,0,dy,1);
      gradient.addColorStop(0,ink);
      gradient.addColorStop(1,ink.slice(0,7)+'00');
      ctx.fillStyle = gradient;
      ctx.fillRect(-1,dy-1,2,2);
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  return sheet;
}
