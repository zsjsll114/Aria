import { cutPaper, disk, fill, glow, line, sheet, sky, wash } from './linebreakPaper.js';

export function portholePaper(ctx, s) {
  sky(ctx, s, '#10283f', '#23546a');
  const { x, y, span } = s;
  glow(ctx,x,y,span*.85,'#f89e617a');
  ctx.save();
  ctx.scale(s.width/1000,s.height/600);
  for(let i=0;i<4;i++){
    ctx.translate(0,27);
    cutPaper(ctx,i%2?'#163955':'#21536a','M0 476L124 511 326 470 513 509 727 481 886 522 1000 469V600H0Z');
    line(ctx,'#79b2c0',1,'M0 476L124 511 326 470 513 509 727 481 886 522 1000 469');
  }
  ctx.restore();
  sheet(ctx, x, y, span);
  disk(ctx, '#102338', 2, 4, 106);
  disk(ctx, wash(ctx, -70, -90, 138, 175, '#ffe1a2', '#ad6649'), 0, 0, 103);
  disk(ctx, '#233849', 0, 0, 99);
  disk(ctx, '#bd8058', 0, 0, 90);
  disk(ctx, '#0d263e', 0, 0, 88);
  for (let i = 0; i < 12; i++) {
    ctx.rotate(Math.PI / 6);
    disk(ctx, '#152339', 0, -94, 3.3);
    disk(ctx, '#f5bc76', 0, -95, 2.4);
  }
  ctx.beginPath();
  ctx.arc(0, 0, 85, 0, 2 * Math.PI);
  ctx.clip();
  ctx.fillStyle = wash(ctx, 0, -85, 0, 113, '#e46457', '#ffdc93');
  ctx.fillRect(-86, -86, 172, 172);
  disk(ctx, '#ffeda6', -34, 4, 33);
  fill(ctx, '#ffe3a7', 'M-87 -22L-35 -24 -6 -21Z M8 -53L52 -58 81 -54Z');
  fill(ctx, '#266c83', 'M-86 17H86V86H-86Z');
  fill(ctx, '#19445f', 'M-92 35L-20 42 46 28 96 36V86H-86Z');
  fill(ctx, '#133049', 'M-86 58L-15 65 29 49 86 55V86H-86Z M-4 31L18 14 44 10 86 -8V42Z');
  fill(ctx, '#fff3ce', 'M18 16L23 -34H36L41 14Z');
  fill(ctx, '#db5541', 'M20 -3L21 -13H38L39 -3Z M22 -24L23 -34H36L37 -24Z');
  fill(ctx, '#192c47', 'M17 -36H42V-32H17Z M19 -48L29 -56 40 -48Z M22 -48H37V-36H22Z');
  fill(ctx, '#ffdb73', 'M24 -46H35V-38H24Z');
  ctx.restore();
}

export function portholeMotion(ctx, s, t) {
  sheet(ctx, s.x, s.y, s.span);
  const spread = 0.5 + 0.5 * Math.sin(t * 1.05);
  ctx.globalAlpha = 0.4 + spread * 0.55;
  fill(ctx, wash(ctx, -58, -40, 88, 0, '#fff6c100', '#fff5b9'), 'M26 -42L-67 -55 -80 -18Z');
  disk(ctx, '#fffec5', 29, -42, 2 + 2 * spread);
  for (let i = 0; i < 14; i++) {
    const y = 19 + i * 3.2,
      x = -35 + Math.sin(i * 7 + t * 2) * 8;
    ctx.fillStyle = i % 3 ? '#ffe19c' : '#ffa45b';
    ctx.fillRect(x - 11, y, 23 - i, 1.3);
  }
  ctx.restore();
}

export function recordPaper(ctx, s) {
  sky(ctx, s, '#9d353c', '#381829');
  glow(ctx,s.x,s.y,s.span*.56,'#140a23d6');
  ctx.save();
  ctx.scale(s.width/1000,s.height/600);
  fill(ctx,'#ec5c483a','M0 441L500 0H655L0 569Z M0 600L299 405 94 600Z');
  ctx.restore();
  sheet(ctx, s.x, s.y, s.span);
  disk(ctx, '#391e35a8', 0, 3, 101);
  disk(ctx, '#ffbe7a', 0, 0, 100);
  disk(ctx, '#141b35', 0, 0, 99.4);
  const shine = ctx.createConicGradient(0.2, 0, 0);
  for (const [pos, tone] of [
    [0, '#151931'],
    [0.15, '#151931'],
    [0.24, '#486187'],
    [0.29, '#1c233f'],
    [0.48, '#11162a'],
    [0.6, '#1e2445'],
    [0.71, '#555575'],
    [0.79, '#1d243e'],
    [1, '#151931'],
  ])
    shine.addColorStop(pos, tone);
  disk(ctx, shine, 0, 0, 97);
  for (let r = 34; r < 97; r += 1.42) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.strokeStyle = r % 12 < 1.42 ? '#060e25' : '#dcedff45';
    ctx.lineWidth = r % 12 < 1.42 ? 0.85 : 0.22;
    ctx.stroke();
  }
  disk(ctx, '#101729', 0, 0, 33);
  ctx.restore();
}

export function recordMotion(ctx, s, t) {
  sheet(ctx, s.x, s.y, s.span, t * 0.83);
  disk(ctx, '#ffd491', 0, 0, 30);
  disk(ctx, '#f25c43', 0, 0, 28.5);
  fill(ctx, '#ffedbb', 'M-23 -9L18 -19 5 19 -3 2Z');
  fill(ctx, '#203965', 'M-23 -9L18 -19 -3 2 -8 10 -9 -2Z');
  fill(ctx, '#4b83b0', 'M-9 -2L18 -19 -3 2 -8 10Z');
  disk(ctx, '#101429', 0, 0, 3.5);
  disk(ctx, '#ffedc3', -0.5, -0.6, 1.65);
  line(ctx, '#f1ddb2aa', 0.8, 'M-84 -10A85 85 0 0 1 -69 -49 M52 40A66 66 0 0 1 15 64');
  ctx.restore();
  sheet(ctx, s.x, s.y, s.span, s.stacked ? -Math.PI / 2 : 0);
  disk(ctx, '#3f2337', -78, -78, 10);
  disk(ctx, '#e8b16e', -78, -78, 8);
  disk(ctx, '#17213b', -78, -78, 5);
  line(ctx, '#101828bb', 3, 'M-78 -78L-56 -29 -45 -18');
  line(ctx, '#fff2bb', 2.1, 'M-78 -78L-55 -30 -44 -19');
  fill(ctx, '#e97942', 'M-51 -20L-45 -26 -36 -17 -42 -11Z');
  ctx.restore();
}

function fields(ctx, s) {
  ctx.save();
  ctx.scale(s.width / 1000, s.height / 600);
  fill(ctx, '#a6c4ae', 'M0 470L229 510 341 499 587 532 817 509 1000 468V600H0Z');
  cutPaper(ctx, '#f1bf67', 'M0 493L218 520 457 531 680 560 1000 496V600H0Z');
  cutPaper(ctx, '#e48553', 'M0 525L414 563 572 600H0Z M1000 496L492 600H752Z');
  fill(ctx, '#285b68', 'M0 560L411 600H0Z M643 600L1000 533V600Z');
  ctx.restore();
}

export function pinwheelPaper(ctx, s) {
  sky(ctx, s, '#f9bd6e', '#fffbda');
  glow(ctx,s.x,s.y,s.span*1.2,'#fff8c9');
  fields(ctx, s);
  sheet(ctx, s.x, s.y, s.span);
  disk(ctx, '#fff5cd', 0, 0, 97);
  line(ctx, '#996243', 4, s.stacked ? 'M0 0L-9 116' : 'M0 0L-33 550');
  ctx.restore();
}

export function pinwheelMotion(ctx, s, t, _lift, progress) {
  sheet(ctx, s.x, s.y, s.span, t * 0.51 + progress * 2.4);
  for (const [base, shade] of [
    ['#ea5042', '#a93042'],
    ['#2c8696', '#1a4d69'],
    ['#ff9d41', '#dc4a31'],
    ['#315daa', '#122d67'],
  ]) {
    fill(ctx, base, 'M0 0L-27 -58 47 -80 26 -23Z');
    fill(ctx, shade, 'M0 0L47 -80 26 -23Z');
    fill(ctx, '#fff5dc91', 'M-27 -58L47 -80 -18 -55Z');
    ctx.rotate(Math.PI / 2);
  }
  disk(ctx, '#fff1c6', 0, 0, 10);
  disk(ctx, '#7a3341', 0, 0, 5);
  ctx.restore();
}

function balloon(ctx, x, y, size) {
  sheet(ctx, x, y, size);
  line(ctx, '#714639', 2, 'M-18 45L-9 79 M18 45L9 79');
  fill(ctx, '#cb4931', 'M-17 53L-58 5 -71 -34 -52 -71 -22 -89 22 -89 52 -71 71 -34 58 5 17 53Z');
  for (const sign of [1, -1]) {
    ctx.save();
    ctx.scale(sign, 1);
    fill(ctx, '#ffdd94', 'M21 -89L52 -71 55 -32 42 7 13 53H5Z');
    fill(ctx, '#fff2c6', 'M21 -89L52 -71 55 -32 29 -24Z');
    fill(ctx, '#fa7342', 'M0 -89H21L32 -32 23 7 6 53H0Z');
    fill(ctx, '#b43336', 'M32 -32L23 7 6 53H0V13Z');
    fill(ctx, '#fd8e50', 'M52 -71L71 -34 55 -32Z');
    ctx.restore();
  }
  fill(ctx, '#293c5b', 'M-18 52H18L13 60H-13Z M-13 75H13L10 92H-10Z');
  fill(ctx, '#c97a40', 'M-12 78H2V92H-10Z');
  ctx.restore();
}

export function balloonPaper(ctx, s) {
  sky(ctx, s, '#6bb6cf', '#ffedca');
  glow(ctx,s.x,s.y,s.span,'#fff2cbda');
  ctx.save();
  ctx.scale(s.width / 1000, s.height / 600);
  fill(ctx, '#fff8debc', 'M0 162L93 147 204 159 295 169H0Z M557 83L906 46 1000 73V86Z M279 397L526 385 836 400Z');
  cutPaper(ctx, '#92b9b8', 'M0 521L178 479 355 523 489 497 620 541 771 505 1000 532V600H0Z');
  cutPaper(ctx, '#548793', 'M0 559L274 518 446 551 577 530 815 556 1000 501V600H0Z');
  cutPaper(ctx, '#2b5273', 'M0 546L436 600H0Z M527 600L784 578 1000 529V600Z');
  ctx.restore();
}

export function balloonMotion(ctx, s, t, lift, progress) {
  const { x, y, span } = s;
  if (!s.stacked) {
    balloon(ctx, x - span * 0.46, y + span * (0.47 - 0.21 * progress), span * 0.245);
    balloon(ctx, x + span * 0.43, y + span * (0.19 - 0.13 * progress), span * 0.162);
  }
  balloon(ctx, x + span * 0.03 * Math.sin(t * 0.58), y + span * (0.07 - 0.14 * progress - 0.012 * lift), span);
}
