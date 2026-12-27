const roles = /作词|作曲|词曲|编曲|填词|谱曲|制作|监制|统筹|企划|策划|出品|发行|版权|录音|混音|母带|和声|配唱|人声|工程师|音乐总监|美术|导演|歌手|演唱|表演|吉他|贝斯|键盘|曲绘|封面|宣发|推广|^词$|^曲$|^OP$|^SP$|lyricist|composer|arrang|producer|supervisor|mixing|mastering|recording|engineer|director|artist|performer|A&R/i;

export function creditParts(text) {
  const parts = /^([^：:]{1,28})[：:]\s*(.+)$/u.exec(text.trim());
  if (!parts || !roles.test(parts[1].trim())) return null;
  return { role:parts[1].trim(), names:parts[2].trim() };
}

// Start the handoff early so the new text is legible on the beat. Never
// spend more than a third of either line in a transition.
export function rollWindow(lines,index,ms,motion) {
  if (!motion || index<0) return null;
  const start = i => Number(lines[i]?.start ?? lines[i]?.time ?? Infinity);
  for (const i of [index,index+1]) {
    if (i<=0 || i>=lines.length) continue;
    const boundary = start(i);
    // A sung final vowel can reach right up to the next line. Keep its
    // colour on screen rather than unpicking it a third of a second early.
    const last = lines[i-1].words?.at(-1);
    const release = Number(last?.end ?? last?.endTime ??
      (Number(last?.start ?? last?.startTime)+Number(last?.duration)));
    const close = release>=boundary-150;
    const span = Math.min(close ? 245 : 460, (boundary-start(i-1))*.32, (start(i+1)-boundary)*.32);
    if (span<145) continue;
    const p = (ms-boundary)/span+(close ? .58 : .68);
    if (p<0 || p>=1) continue;
    return { incoming:i, phase:p*(2-p), boundary, span };
  }
  return null;
}

export function seamPosition(phase) {
  return (phase-.16)/.65;
}

// Within each column the old loops close before the new loops open.
// A short stagger lets the eye follow the new line without mixing glyphs.
export function stitchHandoff(phase, fraction, incoming) {
  const t = phase - .65*(1-fraction);
  const amount = incoming ? (t-.16)/.19 : 1-t/.16;
  const a = Math.max(0,Math.min(1,amount));
  return a*a*(3-2*a);
}

// Change the dye only where the letters are being unpicked. Applying a
// feather to the old cloth keeps the rest of both fabrics at full contrast.
export function blendCloth(ctx,previous,change) {
  const {width:w,height:h} = previous;
  const old = previous.getContext('2d');
  const seam = seamPosition(change.phase);
  const feather = .11*Math.sin(Math.PI*change.phase);
  if (seam+feather<=0) {
    ctx.drawImage(previous,0,0);
    return;
  }
  if (seam-feather>=1) return;
  const x = n => (change.rtl ? n : 1-n)*w;
  const mask = old.createLinearGradient(x(seam-feather),0,x(seam+feather),0);
  mask.addColorStop(0,'#0000');
  mask.addColorStop(1,'#000');
  old.save();
  old.globalCompositeOperation = 'destination-in';
  old.fillStyle = mask;
  old.fillRect(0,0,w,h);
  old.restore();
  ctx.drawImage(previous,0,0);
}

export function drawLoops(ctx, layer, left, top, change, incoming, rtl, px) {
  if (!change) {
    ctx.drawImage(layer,left,top);
    return;
  }
  const alpha = ctx.globalAlpha;
  const w = change.letterWidth || ctx.canvas.width;
  const start = change.letterLeft || 0;
  const step = Math.max(2,Math.round(w/90));
  const amount = x => {
    const width = Math.min(step,layer.width-x);
    const u = Math.min(1,Math.max(0,(left+x+width*.5-start)/w));
    return stitchHandoff(change.phase,rtl ? 1-u : u,incoming);
  };
  for (let x=0;x<layer.width;x+=step) {
    const a = amount(x);
    if (!a) continue;
    // Preserve the exact stitch cutoff, but draw a fully woven run once.
    const source = x;
    if (a===1) while (x+step<layer.width && amount(x+step)===1) x+=step;
    const width = Math.min(layer.width,x+step)-source;
    ctx.globalAlpha = alpha*a;
    const pull = (1-a)*px;
    const height = layer.height-Math.round(pull*.32);
    const y = top+Math.round(pull*(incoming ? .22 : .1));
    ctx.drawImage(layer,source,0,width,layer.height,left+source,y,width,height);
  }
  ctx.globalAlpha = alpha;
}

// A short length of slack follows the loose end, behind the letters.
// Its endpoints are actual stitches, not the edges of the text box.
export function returnYarn(ctx,from,to,change,color,motion,next=color) {
  if (!from || !to || change.span<280 || !motion) return;
  const t = Math.max(0,Math.min(1,seamPosition(change.phase)));
  if (!t || t===1) return;
  const size = Math.min(from.size,to.size);
  const tension = Math.sin(Math.PI*t);
  const slack = size*.37*tension*Math.min(1.2,motion);
  const p = Math.max(1.3,size*.038);
  const dx = to.x-from.x, dy = to.y-from.y;
  ctx.save();
  ctx.globalAlpha = Math.min(1,4*tension)*Math.min(1,motion);
  ctx.translate(from.x,from.y);
  ctx.rotate(Math.atan2(dy,dx));
  const half = Math.hypot(dx,dy)*.5;
  ctx.translate(half,0);
  ctx.beginPath();
  ctx.moveTo(-half,0);
  ctx.bezierCurveTo(-half*.6,0,-slack*.56,slack*.86,0,slack*.56);
  ctx.bezierCurveTo(slack*.5,slack*.28,-slack*.36,-slack*.46,-slack*.18,0);
  ctx.quadraticCurveTo(0,slack*.4,half,0);
  ctx.lineCap = 'round';
  ctx.shadowColor = '#30160988';
  ctx.shadowBlur = p*.75;
  ctx.shadowOffsetY = p*.65;
  ctx.lineWidth = p;
  const dye = ctx.createLinearGradient(-half,0,half,0);
  dye.addColorStop(.24,color);
  dye.addColorStop(.76,next);
  ctx.strokeStyle = dye;
  ctx.stroke();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#fff1ca9c';
  ctx.lineWidth = p*.24;
  ctx.setLineDash([p*.72,p*.42]);
  ctx.stroke();
  ctx.restore();
}
