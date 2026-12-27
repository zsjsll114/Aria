import { cutPaper, disk, fill, glow, line, paperPlane, wash } from './linebreakPaper.js';

function sparkle(ctx, x, y, size, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  fill(ctx, color, 'M0 -1Q.06 -.1 .77 0Q.06 .1 0 1Q-.06 .1 -.77 0Q-.06 -.1 0 -1Z');
  ctx.restore();
}

export function cranePaper(ctx, s) {
  const { width: w, height: h, span, x, y } = s;
  ctx.fillStyle = wash(ctx, 0, 0, w * .12, h, '#090f2e', '#395596');
  ctx.fillRect(0, 0, w, h);
  glow(ctx,x+span*.2,y+span*.27,span*1.24,'#7d8dff58');
  glow(ctx,w*.68,h*.96,h*.73,'#df75a454');
  for (let i = 0; i < 180; i++) {
    const px = w * ((i * .618034) % 1), py = h * ((i * i * .41421) % 1);
    disk(ctx, '#ffe8b891', px, py, .4 + (i % 4) * .24);
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(span / 200, span / 200);
  // Orbital lines are printed on the indigo sheet, underneath the folded bird.
  ctx.save();
  ctx.rotate(-.57);
  for (let r = 107; r < 137; r += 12) {
    ctx.strokeStyle = '#fddd9639';
    ctx.lineWidth = .48;
    ctx.beginPath();
    ctx.ellipse(0, 0, r, r * .49, 0, 0, 2 * Math.PI);
    ctx.stroke();
  }
  ctx.restore();
  glow(ctx,-27,-75,63,'#ffd47891');
  fill(ctx, '#ffe6a6', 'M-30 -95A22 22 0 1 0 -6 -70A21 21 0 0 1 -30 -95Z');
  ctx.restore();
  ctx.save();
  ctx.scale(w / 1000, h / 600);
  cutPaper(ctx, wash(ctx,0,437,0,165,'#9da5d3','#24356a'), 'M0 453L172 531 325 491 482 555 659 508 814 545 1000 475V600H0Z');
  fill(ctx,'#404e85','M0 453L172 531 45 499 0 513Z M325 491L482 555 383 536Z M854 528L1000 475 947 546Z');
  cutPaper(ctx, '#192952', 'M0 503L241 559 402 539 592 575 853 544 1000 510V600H0Z');
  cutPaper(ctx, '#0a1534', 'M0 488L180 595 452 569 698 600H0Z M625 600L1000 524V600Z');
  ctx.restore();
}

export function craneMotion(ctx, s, t, lift) {
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.scale(s.span / 200, s.span / 200);
  for (const [x, y, r] of [[-79,-39,4], [46,-75,6], [68,42,4], [-51,60,6], [97,-63,3]]) {
    sparkle(ctx, x, y, r * (1 + Math.sin(t * 1.6 + x) * .34), '#ffeabb');
  }
  ctx.translate(4 * Math.sin(t * .76), 8 - 5 * Math.cos(t * 1.2) - 4 * lift);
  ctx.rotate(.024 * Math.sin(t));
  // Two wings hinge at the breast. The neck, head and tail are rigid folds.
  const wing = .91 + .11 * Math.sin(t * 1.55) + lift * .05;
  ctx.save();
  ctx.scale(1, wing);
  fill(ctx, '#9bb8d9', 'M-16 21L23 -68 38 -4 23 23Z');
  fill(ctx, '#d2e2eb', 'M23 -68L16 9 -16 21Z');
  ctx.restore();
  fill(ctx, '#ffe3b0', 'M-25 32L-100 -8 1 14Z');
  fill(ctx, '#ed8359', 'M-100 -8L-11 18 -25 32Z');
  fill(ctx, '#f4e7d2', 'M1 16L73 -43 103 -23 78 -28 36 30Z');
  fill(ctx, '#9cbada', 'M8 26L73 -43 75 -30 33 32Z');
  fill(ctx, '#ff794f', 'M73 -43L103 -23 78 -28Z');
  fill(ctx, '#fff4da', 'M-36 7L26 -4 38 21 -2 48 -25 32Z');
  fill(ctx, '#b5cbdc', 'M-25 32L38 21 -2 48Z');
  fill(ctx, '#ef714c', 'M-36 7L38 21 -25 32Z');
  ctx.save();
  ctx.scale(1, wing);
  fill(ctx, '#fff7df', 'M-28 24L-72 -72 -4 -23 26 18Z');
  fill(ctx, '#c5d9ed', 'M-72 -72L-11 9 -28 24Z');
  fill(ctx, '#f4c38b', 'M-72 -72L-4 -23 26 18Z');
  fill(ctx, '#ffecd1', 'M-72 -72L-2 -16 21 15Z');
  ctx.restore();
  ctx.restore();
}

export function postcardPaper(ctx, s) {
  const { width: w, height: h, x, y, span } = s;
  ctx.fillStyle = wash(ctx, 0, 0, w, h, '#fffaf2', '#ead3b0');
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.scale(w/1000,h/600);
  cutPaper(ctx,wash(ctx,227,412,34,91,'#eedabc','#fff4da'),'M0 600L330 492 560 562 1000 425V600Z');
  cutPaper(ctx,wash(ctx,18,464,140,143,'#fff3da','#eed6b2'),'M0 437L505 600H0Z');
  ctx.restore();
  const unit = Math.min(w, h);
  // Diagonal airmail edges with a fine inset keyline.
  const band = unit * .015;
  for (const edge of [0, h - band]) {
    ctx.save();
    ctx.translate(0, edge);
    ctx.scale(band, band);
    for (let i = -1; i < w / band; i += 4.8) {
      fill(ctx, '#27558e', `M${i} 1l.8 -1h1.5l-.8 1Z`);
      fill(ctx, '#d85f4a', `M${i + 2.4} 1l.8 -1h1.5l-.8 1Z`);
    }
    ctx.restore();
  }
  ctx.strokeStyle = '#89594257';
  ctx.lineWidth = Math.max(1, unit * .0015);
  ctx.strokeRect(band * 1.6, band * 1.6, w - band * 3.2, h - band * 3.2);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(span / 200, span / 200);
  ctx.rotate(.105);
  ctx.fillStyle = '#8364453d';
  ctx.fillRect(-67, -73, 140, 162);
  cutPaper(ctx,'#fffdf0','M-70 -80H70V82H-70Z');
  for (let i = -60; i <= 60; i += 10) {
    disk(ctx, '#f4e9d0', i, -80, 2.6);
    disk(ctx, '#eddcbb', i, 82, 2.6);
  }
  for (let j = -70; j <= 70; j += 10) {
    disk(ctx, '#f4e9d0', -70, j, 2.6);
    disk(ctx, '#eddcbb', 70, j, 2.6);
  }
  ctx.fillStyle = '#83c4c9';
  ctx.fillRect(-60, -70, 120, 142);
  disk(ctx, '#ffdb94', 16, -24, 28);
  fill(ctx, '#fff1cf', 'M-60 -40L-25 -45 1 -40H-60Z M25 -19L60 -22V-18Z');
  fill(ctx, '#407799', 'M-60 10L-5 -25 60 18V72H-60Z');
  fill(ctx, '#fff2d7', 'M-36 -5L-5 -25 22 -7 2 -14 4 -9 -8 -15 -17 -11 -15 -16Z');
  fill(ctx, '#1c4471', 'M-60 -1L0 27 60 4V72H-60Z');
  fill(ctx, '#53a5b7', 'M-60 30H60V72H-60Z');
  fill(ctx, '#173356', 'M-60 39L0 60 60 39V72H-60Z');
  fill(ctx, '#ffe2a4', 'M-24 38L49 37 22 39Z M-10 44L31 43 5 45Z');
  ctx.strokeStyle = '#254963';
  ctx.lineWidth = 1;
  ctx.strokeRect(-62, -72, 124, 146);
  ctx.restore();
}

export function postcardMotion(ctx, s, t, lift) {
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.scale(s.span / 200, s.span / 200);
  ctx.translate(-36, 53);
  ctx.rotate(-.19 + .035 * Math.sin(t * .58));
  ctx.strokeStyle = '#233b55bd';
  ctx.lineWidth = 1.45;
  for (const r of [28, 33]) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, 2 * Math.PI);
    ctx.stroke();
  }
  for (let i = -12; i <= 12; i += 6) {
    line(ctx, '#233b55c7', 1.4, `M34 ${i}c32 -14 39 14 73 0`);
  }
  ctx.scale(.265, .265);
  paperPlane(ctx);
  ctx.restore();
  if (s.stacked) return;
  // A second tiny paper dart passes along the return path below the stamp.
  ctx.save();
  ctx.translate(s.x, s.y + s.span * .67);
  ctx.scale(s.span / 200, s.span / 200);
  const slide = Math.sin(t * .56) * 34;
  ctx.setLineDash([2.5, 3.5]);
  ctx.lineDashOffset = -t * 6;
  line(ctx, '#9c4938', 1, `M-105 11Q-50 25 ${slide} 0`);
  ctx.translate(slide, -lift * 3);
  ctx.scale(.28, .28);
  paperPlane(ctx);
  ctx.restore();
}

function fan(ctx, x, y, angle, radius, opening) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(radius, radius);
  const colors = ['#5a182c','#dc452d','#98202a','#ed5c31','#af2c2a','#f49a4b','#cc4a29','#ffbf61',
    '#ae352d','#ed5330','#8d222b','#ec5e32','#a02c28','#ff8f46','#c5472e','#ffb96c','#762035'];
  const step = opening / colors.length;
  ctx.rotate(-opening / 2);
  for (let i = 0; i < colors.length; i++) {
    const edge = 1 - .06 * (i % 2);
    const next = 1 - .06 * ((i + 1) % 2);
    const ex = next * Math.cos(step), ey = next * Math.sin(step);
    fill(ctx, wash(ctx,0,0,edge,0,'#601932',colors[i]), `M0 0H${edge}L${ex} ${ey + .003}Z`);
    fill(ctx, '#fffae171', `M0 0L${edge} 0 ${edge - .04} .008Z`);
    for(const k of [.71,.86,.89]) line(ctx, '#ffe5a79c', .005, `M${edge * k} 0L${ex * k} ${ey * k}`);
    disk(ctx,'#ffda8b',edge*.795,ey*.385,.014);
    ctx.rotate(step);
  }
  ctx.restore();
}

export function fanPaper(ctx, s) {
  const { width: w, height: h } = s;
  ctx.fillStyle = wash(ctx, 0, 0, w, h, '#ecad79', '#ffe7be');
  ctx.fillRect(0, 0, w, h);
  glow(ctx,w*.5,h*.5,Math.min(w*.64,h*.81),'#fffaca');
  ctx.save();
  ctx.translate(w / 2, h / 2);
  const r = Math.min(w, h);
  for (let i = 0; i < 4; i++) {
    ctx.strokeStyle = '#b76b4540';
    ctx.lineWidth = r * .0013;
    ctx.beginPath();
    ctx.arc(0, 0, r * (.475 + i * .026), 0, 2 * Math.PI);
    ctx.stroke();
  }
  ctx.restore();
}

export function fanMotion(ctx, s, t, lift) {
  const { width: w, height: h, stacked } = s;
  const radius = Math.min(w * (stacked ? .54 : .26), h * (stacked ? .24 : .58));
  const turn = .06 * Math.sin(t * .67);
  const opening = 1.85 + turn + .07 * lift;
  fan(ctx, -.07 * w, .01 * h, .74 + turn, radius, opening);
  fan(ctx, 1.07 * w, .99 * h, Math.PI + .74 + turn, radius, opening);
  for (let i = 0; i < 16; i++) {
    const sign = i % 2 ? -1 : 1;
    const drift = (i * .41 + t * .024) % 1;
    const x = w * (.5 + sign * ((stacked ? .45 : .41) + .027 * Math.sin(i * 7.5 + t * .43)));
    const y = h * drift;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(i + t * .48);
    const size = radius * (.018 + .015 * (i % 4));
    ctx.scale(size, size);
    fill(ctx, i % 3 === 0 ? '#b63827' : '#9b452f', 'M-1 .42L0 -.35 1 -.72 .12 .36Z');
    fill(ctx, '#ffbb70', 'M-1 .42L.1 .36 .6 .9Z');
    ctx.restore();
  }
}

export function cloudsPaper(ctx, s) {
  const { width: w, height: h } = s;
  ctx.fillStyle = wash(ctx, 0, 0, 0, h, '#629fca', '#ffe9c4');
  ctx.fillRect(0, 0, w, h);
  const r = Math.min(w, h) * .16;
  disk(ctx, '#fff2c42b', w * .64, h * .35, r * 1.28);
  disk(ctx, '#ffedba', w * .64, h * .35, r);
}

export function cloudsMotion(ctx, s, t) {
  const { width: w, height: h } = s;
  const unit = Math.min(w * .48, h * .56);
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.translate(0, h * (.56 + i * .13));
    ctx.scale(w / 1000, h / 600);
    ctx.translate(-((t * (13 + i * 17) + i * 190) % 1000), 0);
    for (let j = 0; j < 2; j++) {
      fill(ctx, ['#ffefd2','#f6f4e7','#b9d4df'][i], 'M0 0L160 -54 249 -18 379 -34 501 8 735 -65 827 -18 915 -31 1000 0V300H0Z');
      fill(ctx, '#82abcd59', 'M0 0L160 -54 94 12 379 -34 213 51 0 38Z M501 8L735 -65 664 20 915 -31 800 42Z');
      ctx.translate(1000, 0);
    }
    ctx.restore();
  }
  ctx.save();
  ctx.translate(w * (.48 + .11 * Math.sin(t * .39)), h * (.45 + .05 * Math.cos(t * .72)));
  ctx.scale(unit / 140, unit / 140);
  ctx.rotate(.26 + .12 * Math.sin(t * .8));
  ctx.setLineDash([3, 4]);
  ctx.lineDashOffset = t * 20;
  line(ctx, '#42658a', .9, 'M-28 34Q-74 113 -350 127');
  paperPlane(ctx);
  ctx.restore();
}
