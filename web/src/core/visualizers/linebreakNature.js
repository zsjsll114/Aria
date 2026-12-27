import { cutPaper, disk, fill, glow, line, sheet, sky, wash } from './linebreakPaper.js';

function leaves(ctx, x, y, size, angle, color) {
  sheet(ctx, x, y, size, angle);
  line(ctx, color, 1.6, 'M0 0Q47 -38 109 -23');
  for (let i = 0; i < 6; i++) {
    const sign = i % 2 ? 1 : -1;
    ctx.save();
    ctx.translate(24 + i * 15, -13 - Math.sin(i * 0.55) * 13);
    ctx.rotate(sign * (1 - i * 0.1));
    fill(ctx, color, 'M0 0Q34 -18 85 9Q28 6 0 0');
    ctx.restore();
  }
  ctx.restore();
}

export function bambooPaper(ctx, s) {
  sky(ctx, s, '#7db2a5', '#fff7d8');
  const { width: w, height: h } = s;
  glow(ctx, w*.57,h*.34,Math.min(w,h)*.72,'#ffefbde7');
  disk(ctx, '#fffde188', w * 0.57, h * 0.34, Math.min(w, h) * 0.23);
  ctx.save();
  ctx.scale(w / 1000, h / 600);
  fill(ctx, '#9ec9ad96', 'M0 352L90 394 201 465 291 478 365 509 529 489 647 524 899 394 1000 387V600H0Z');
  fill(ctx, '#4e918b78', 'M0 410L320 556 521 575 787 504 864 478 1000 458V600H0Z');
  fill(ctx, '#23605e9c', 'M0 518L147 548 381 600H0Z M597 600L889 538 1000 533V600Z');
  ctx.restore();
  for (const side of [1, -1]) {
    ctx.save();
    if (side < 0) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    for (let i = 0; i < 4; i++) {
      const u = Math.min(w, h);
      const ink = ['#8fba9d', '#5b9683', '#317463', '#154c47'][i];
      const size = u * (0.012 + i * 0.004);
      const top = w * (0.114 - i * 0.033);
      ctx.save();
      ctx.translate(top, 0);
      ctx.transform(1, 0, ((i % 2 ? 0.036 : -0.074) * w) / h, 1, 0, 0);
      for (let k = -1; k < 6; k++) {
        const y = h * (k * 0.205 + 0.09 * Math.sin(i * 8 + side));
        ctx.fillStyle = ink;
        ctx.fillRect(-size / 2, y, size, h * 0.205 - 1);
        ctx.fillRect(-size * 0.62, y, size * 1.24, size * 0.25);
        ctx.fillStyle = '#dbf2b337';
        ctx.fillRect(-size * 0.41, y, size * 0.21, h * 0.201);
      }
      ctx.restore();
    }
    ctx.restore();
  }
}

export function bambooMotion(ctx, s, t) {
  const { width: w, height: h } = s;
  for (const side of [1, -1]) {
    ctx.save();
    if (side < 0) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    for (let i = 0; i < 5; i++) {
      const scale = w * (s.stacked ? 0.112 : 0.168);
      leaves(
        ctx,
        w * 0.023,
        h * (0.042 + i * 0.215 + 0.038 * side),
        scale,
        0.32 * side + 0.13 * Math.sin(t * 0.9 + i),
        i % 2 ? '#337660' : '#164e46'
      );
    }
    ctx.restore();
  }
  for (let i = 1; i < 24; i++) {
    const x = w * (0.5 + 0.42 * Math.sin(37 * i + 0.065 * t)),
      y = h * ((i * 0.618 + t * 0.035) % 1);
    disk(ctx, '#fff7b3cc', x, y, 1 + Math.sin(i + t) * 0.7);
  }
}

function lily(ctx, x, y, size) {
  sheet(ctx, x, y, size);
  cutPaper(ctx, '#307669', 'M0 0L80 -41A90 90 0 1 0 89 16Z');
  fill(ctx, '#58a67b', 'M0 0L-61 -66A90 90 0 0 1 80 -41Z M0 0L-83 34 -52 73Z');
  for (let i = 0; i < 9; i++) {
    ctx.rotate((Math.PI * 2) / 9);
    fill(ctx, '#ff9f8e', 'M0 0Q-30 -42 0 -68Q26 -31 0 0Z');
    fill(ctx, '#fff4da', 'M0 0Q23 -37 0 -68Z');
  }
  disk(ctx, '#ffc458', 0, 0, 15);
  ctx.restore();
}

export function koiPaper(ctx, s) {
  sky(ctx, s, '#73bdb7', '#cfeddb');
  const { width: w, height: h } = s;
  glow(ctx,w*.5,h*.52,Math.max(w,h)*.61,'#fffbd4e7');
  ctx.save();
  ctx.scale(w/1000,h/600);
  fill(ctx,'#f4fff333','M230 0H392L102 600H44Z M480 0H508L230 600H197Z M669 0H866L435 600H384Z');
  ctx.restore();
  const size = Math.min(w * 0.3, h * 0.33);
  lily(ctx, w * 0.055, h * 0.04, size);
  lily(ctx, w * 0.96, h * 0.98, size * 0.87);
}

function koi(ctx, t, color) {
  ctx.save();
  ctx.translate(0, 44);
  ctx.rotate(0.28 * Math.sin(t * 2.3));
  fill(ctx, '#fff4d4', 'M-10 0L-44 56 0 35 37 59 8 -4Z');
  fill(ctx, color, 'M0 4L0 35 37 59Z M0 4L-44 56 -18 19Z');
  ctx.restore();
  fill(ctx, '#fff9df', 'M-18 -21L-55 7 -23 3 20 -2 58 13 14 -23Z');
  fill(ctx, '#eddbb9', 'M-32 -42L-18 -69 5 -76 26 -58 31 -20 1 53 -25 8Z');
  fill(ctx, '#fffeec', 'M-32 -42L-18 -69 5 -76 26 -58 -3 4 1 53 -25 8Z');
  fill(ctx, color, 'M-32 -42L-18 -69 5 -76 20 -63 -9 -35Z M-8 -16L24 -8 10 25 -18 5Z M-9 35L7 34 1 53Z');
  disk(ctx, '#192442', -20, -54, 3);
  disk(ctx, '#192442', 14, -60, 3);
}

export function koiMotion(ctx, s, t, _lift, progress) {
  const { width: w, height: h, stacked } = s;
  const size = stacked ? Math.min(w * 0.31, h * 0.17) : Math.min(w * 0.225, h * 0.32);
  for (const side of [1, -1]) {
    const x = stacked ? w * (0.5 + side * (0.24 - progress * 0.46)) : w * (0.5 - side * (0.405 + 0.018 * Math.sin(t)));
    const y = stacked ? h * (0.5 - side * 0.337) : h * (0.5 + side * (0.32 - progress * 0.59));
    sheet(ctx, x, y, size);
    for (let i = 0; i < 3; i++) {
      const r = (t * 0.26 + i / 3) % 1;
      ctx.strokeStyle = '#fffde5';
      ctx.lineWidth = 1.6;
      ctx.globalAlpha = 1 - r;
      ctx.beginPath();
      ctx.arc(0, 0, 63 + r * 155, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.rotate((side === 1 ? 0 : Math.PI) + (stacked ? -Math.PI / 2 : 0) + 0.14 * Math.sin(t * 1.5));
    koi(ctx, t, side === 1 ? '#ee5638' : '#194979');
    ctx.restore();
  }
}

export function foxPaper(ctx, s) {
  sky(ctx, s, '#f4b974', '#fff0bc');
  const {width:w,height:h}=s;
  glow(ctx,w*.42,h*.5,w*.63,'#fffcdcd9');
  ctx.save();
  ctx.scale(w/1000,h/600);
  fill(ctx,'#e9aa62','M0 479L183 536 264 500 389 535 601 491 792 528 1000 471V600H0Z');
  cutPaper(ctx,'#d76a3c','M0 556L280 532 508 583 748 492 1000 544V600H0Z');
  cutPaper(ctx,'#773545','M0 531L562 600H0Z M1000 488L594 600H1000Z');
  for (const x of [8,66,952,990]) {
    const y= 521 + x%27;
    sheet(ctx,x,y,x%3===0 ? 195:136);
    cutPaper(ctx, '#b23b25','M0 -222L-36 -144 -48 -71 -8 -8 24 -27 41 -139Z');
    fill(ctx,'#f97930','M0 -222L-36 -144 -48 -71 -8 -8Z');
    fill(ctx,'#592a34','M-9 -135L-12 -70 -34 -101 -13 -58 -10 32 1 30 -4 -77 19 -113 -5 -85Z');
    ctx.restore();
  }
  ctx.restore();
  sheet(ctx, s.x, s.y, s.span);
  disk(ctx, wash(ctx,0,-90,0,176,'#fff9d4','#ffad50'), 0, -4, 86);
  fill(ctx, '#da9056', 'M-124 77L-53 56 2 52 114 72 0 92Z');
  fill(ctx, '#f4b461', 'M-124 77L-18 63 114 72 5 79Z');
  ctx.restore();
}

export function foxMotion(ctx, s, t, lift) {
  sheet(ctx, s.x, s.y, s.span);
  for(let i=0;i<9;i++){
    const v=(t*.062+i*.313)%1;
    sheet(ctx, (i%2?1:-1)*(92+18*Math.sin(t*.72+i)),-115+v*196, 11+i, i+t*.85);
    ctx.globalAlpha=Math.sin(v*Math.PI);
    fill(ctx,i%2?'#db5229':'#bc4131','M-78 0L-6 -52 93 0 -25 56Z');
    fill(ctx,'#ffa14c','M-78 0L-6 -52 93 0Z');
    ctx.restore();
  }
  ctx.save();
  ctx.translate(35, 48);
  ctx.rotate(0.12 * Math.sin(t * 1.3) - lift * 0.04);
  fill(ctx, '#b13e30', 'M0 18L54 -2 71 -87 14 -44Z');
  fill(ctx, '#f57730', 'M0 10L41 -24 71 -87 14 -44Z');
  fill(ctx, '#fff8e0', 'M71 -87L23 -51 45 -40 54 -28Z');
  ctx.restore();
  fill(ctx, '#a53728', 'M-40 66L-17 -27 24 -8 57 56 -8 68Z');
  fill(ctx, '#ec6226', 'M-17 -27L24 -8 57 56 -11 32Z');
  fill(ctx, '#fff1c8', 'M-40 66L-17 -27 1 22 -19 66Z');
  fill(ctx, '#582838', 'M-40 66L-33 42 -28 66Z M-19 66L-13 44 -8 67Z');
  ctx.translate(-29, -19);
  ctx.rotate(0.065 * Math.sin(t * 0.9) - lift * 0.09);
  fill(ctx, '#f37025', 'M-55 -54L-12 -34 44 -62 38 -9 3 36 -49 1Z');
  fill(ctx, '#832738', 'M-49 -43L-20 -28 -45 -16Z M33 -49L12 -26 34 -19Z');
  fill(ctx, '#fff7d1', 'M-49 1L-28 -6 3 30 14 -5 38 -9 3 36Z');
  fill(ctx, '#ce4724', 'M-12 -34L3 30 14 -5Z');
  fill(ctx, '#202740', 'M-32 -7L-18 1 -25 1Z M8 0L25 -9 17 1Z M-4 28L9 26 3 36Z');
  ctx.restore();
}

export function snowPaper(ctx, s) {
  sky(ctx, s, '#122c4a', '#43858c');
  const { width: w, height: h } = s;
  glow(ctx,w*.71,h*.77,h*.41,'#ef967588');
  ctx.save();
  ctx.scale(w / 1000, h / 600);
  fill(ctx, '#305b71', 'M0 461L160 368 320 424 549 385 727 454 920 374 1000 397V600H0Z');
  cutPaper(ctx, '#c5e2e1', 'M0 433L177 470 505 487 847 440 1000 449V600H0Z');
  fill(ctx, '#7faac2', 'M0 460L434 491 945 449 674 513 0 552Z');
  cutPaper(ctx, '#edf2e3', 'M0 544L251 491 602 540 1000 480V600H0Z');
  ctx.restore();
  for (let i = 0; i < 27; i++) {
    const x = (w * i) / 26;
    if (x > w * 0.58 && x < w * 0.86) continue;
    sheet(ctx, x, h * (0.79 + 0.06 * Math.sin(i * 47)), Math.min(w, h) * (0.19 + 0.08 * Math.cos(i * 5)));
    fill(ctx, '#164357', 'M0 -121L-30 -53 -16 -58 -41 -22 -22 -26 -49 15H46L21 -26 40 -22 16 -58 30 -53Z');
    fill(ctx, '#99c7cb', 'M0 -121L-30 -53 -12 -66 -41 -22 -14 -44 -49 15 -4 -6Z');
    ctx.restore();
  }
  sheet(ctx, w * 0.728, h * 0.772, Math.min(w, h) * 0.266);
  fill(ctx, '#613840', 'M-72 -33L-36 -70H44L75 -32V15H-72Z');
  fill(ctx, '#273a56', 'M-71 -30H9V15H-71Z M-45 -89H-30V-49H-45Z');
  fill(ctx, '#f4f2df', 'M-84 -28L-42 -72H45L86 -26 69 -30 44 -57 16 -29Z');
  fill(ctx, '#ffbb59', 'M-57 -17H-37V4H-57Z M-25 -17H-5V4H-25Z M34 -32H53V-10H34Z');
  ctx.restore();
}

export function snowMotion(ctx, s, t) {
  const { width: w, height: h } = s;
  ctx.fillStyle = '#fffbee';
  for (let i = 0; i < 126; i++) {
    const layer = i % 4;
    const x = w * ((i * 0.618 + t * 0.008 + 0.02 * Math.sin(t + i) + 1) % 1);
    const y = h * ((i * i * 0.4142 + t * (0.026 + layer * 0.014)) % 1);
    ctx.globalAlpha = y < h * 0.61 && x > 0.09 * w && x < 0.9 * w ? 0.25 : 0.9;
    ctx.beginPath();
    ctx.arc(x, y, (0.6 + layer * 0.48) * Math.min(1.5, h / 680), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}
