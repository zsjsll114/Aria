import { cutPaper, disk, fill, glow, line, wash } from './linebreakPaper.js';

// Landmarks are fitted to the lyric column. The water and roofline stretch
// across the viewport, while the sun, boat and railway keep their proportions.
function gulls(ctx, t, unit, color) {
  ctx.save();
  ctx.scale(unit, unit);
  for (const [x, y, size] of [[0,0,1], [-29,12,.68], [24,-15,.54], [53,-9,.45]]) {
    ctx.save();
    ctx.translate(x, y + 3 * Math.sin(t + x));
    ctx.scale(size, size);
    const tip = -6 - Math.sin(t * 2 + x) * 4;
    fill(ctx, color, `M-14 ${tip}Q-6 -7 0 0Q5 -6 13 ${tip}Q6 -4 0 4Q-5 -4 -14 ${tip}`);
    ctx.restore();
  }
  ctx.restore();
}

export function harbourPaper(ctx, s) {
  const { width: w, height: h, x, y, span, stacked } = s;
  ctx.fillStyle = wash(ctx, 0, 0, 0, y, '#89c8cf', '#fff6d6');
  ctx.fillRect(0, 0, w, h);
  glow(ctx,x,y-span*.42,span*.91,'#ffe293e6');
  const horizon = y - span * .12;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(span / 200, span / 200);
  disk(ctx, wash(ctx, 0, -160, 0, 130, '#fa7149', '#ffc46f'), -27, -86, 63);
  fill(ctx, '#fff5da', 'M-190 -101L-78 -108 -43 -105 -33 -102Z M-65 -59L43 -66 98 -61Z M-37 -49L86 -54 62 -49Z');
  fill(ctx, '#82b6b4', 'M-340 -94L-212 -72 -160 -81 -66 -33 -10 -22H-340Z M21 -20L77 -54 94 -47 127 -23Z');
  fill(ctx, '#347d8d', 'M-300 -111L-131 -59 -95 -36 -20 -24H-300Z M25 -24L69 -41 90 -37 108 -24Z');
  ctx.restore();
  ctx.save();
  ctx.translate(0, horizon);
  ctx.scale(w / 1000, (h - horizon) / 200);
  fill(ctx, wash(ctx, 0, 0, 0, 195, '#5ab9be', '#12507d'), 'M0 0H1000V200H0Z');
  if (!stacked) fill(ctx, '#fff5d8', 'M328 0H1000V36L773 20 621 28Z');
  cutPaper(ctx, wash(ctx,0,65,0,139,'#46adba','#11677f'), 'M0 84L370 109 628 74 804 96 1000 66V200H0Z');
  cutPaper(ctx, wash(ctx,0,85,0,105,'#21778a','#103e62'), 'M0 99L181 117 376 157 628 112 762 136 1000 102V200H0Z');
  cutPaper(ctx, '#0f345e', 'M0 124L580 200H0Z M431 200L1000 130V200Z');
  fill(ctx, '#9ee2d7', 'M0 65L143 72 0 68Z M392 102L603 77 637 77Z M752 131L995 101 961 109Z');
  fill(ctx, '#ff9061', 'M1000 124L895 149 1000 132Z M0 134L126 152 0 138Z');
  ctx.restore();
  // Short tapered glints in the sun's reflection, broken by wavelets.
  for (let i = 0; i < 34; i++) {
    const px = x + span * (Math.sin(11 * i) * .15 - .16);
    const py = horizon + span * (.018 + i * .012);
    const len = span * (.075 + .05 * Math.cos(i * 5));
    ctx.fillStyle = i % 3 ? '#fff3c68c' : '#ffd899d0';
    ctx.fillRect(px - len, py, 2 * len, span * .004);
  }
}

export function harbourMotion(ctx, s, t, lift) {
  const { x, y, span } = s;
  ctx.save();
  ctx.translate(x + span * (.22 + .035 * Math.sin(t * .32)), y - span * .68);
  gulls(ctx, t, span / 200, '#215473');
  ctx.restore();
  ctx.save();
  ctx.translate(x + span * .038 * Math.sin(t * .47), y + span * .011 * Math.sin(t * 1.7));
  ctx.scale(span / 200, span / 200);
  fill(ctx, '#14396955', 'M-73 21L54 22 27 34 -13 32 -31 39 -61 28Z');
  ctx.rotate(.032 * Math.sin(t * 1.7 + .8) + lift * .012);
  fill(ctx, '#ffe5b9', 'M-71 -6L-10 -126 -13 -4Z');
  fill(ctx, '#fffdf0', 'M-71 -6L-10 -126 -41 -17Z');
  fill(ctx, '#ca3d2b', 'M-10 -126L-12 4 59 -9Z');
  fill(ctx, '#fe7646', 'M-10 -126L14 -25 59 -9Z');
  fill(ctx, '#9b2d32', 'M-10 -126L-2 -28 -12 4Z');
  fill(ctx, '#fff3c8', 'M-9 -124L-14 -7 -10 -6Z');
  fill(ctx, '#102b5a', 'M-99 -16L-21 2 100 -22 52 24 -62 23Z');
  fill(ctx, '#3565a0', 'M-99 -16L-21 2 -62 23Z M-22 2L52 24 -62 23Z');
  fill(ctx, '#faf3d9', 'M-99 -16L-21 2 100 -22 -21 6Z');
  fill(ctx, '#ee613d', 'M35 -9L100 -22 77 0Z');
  ctx.restore();
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(span / 200, span / 200);
  ctx.translate(6 * Math.sin(t), 0);
  fill(ctx, '#d3fcf1', 'M-130 24L-47 21 -8 24Z M-17 28L80 24 100 25Z M-87 39L-22 37 -28 40Z');
  ctx.restore();
}

function windows(ctx, w, h, base, unit, near) {
  // Use an irregular skyline, with one lit facade and a darker return plane.
  for (let i = 0, x = -unit; x < w; i++) {
    const bw = unit * (1.35 + .8 * Math.cos(i * 13.7));
    const y = base - unit * (.83 + .6 * Math.sin(i * 21.3) + Math.abs(x / w - .5));
    ctx.fillStyle = near ? '#3b3c65' : '#ac6566';
    ctx.fillRect(x, y, bw + 1, h - y);
    ctx.fillStyle = near ? '#222d52' : '#804e60';
    ctx.fillRect(x, y, bw * .28, h - y);
    ctx.fillRect(x - 1, y - unit * .06, bw + 3, unit * .08);
    ctx.fillRect(x + bw * .22, y - unit * .32, bw * .35, unit * .32);
    ctx.fillStyle = near ? '#fbb174' : '#ffd99d';
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        if ((r + i + c * 3) % 5 < 2) continue;
        ctx.fillRect(x + bw * (.39 + c * .18), y + unit * (.16 + r * .35), bw * .09, unit * .17);
      }
    }
    x += bw;
  }
}

export function roofsPaper(ctx, s) {
  const { width: w, height: h } = s;
  const unit = Math.min(h, w);
  ctx.fillStyle = wash(ctx, 0, 0, 0, h * .82, '#d88185', '#ffe7bc');
  ctx.fillStyle.addColorStop(.45,'#ffbc8f');
  ctx.fillRect(0, 0, w, h);
  glow(ctx,w*.81,h*.68,unit*.61,'#fff88beb');
  disk(ctx, '#fff7ce', w * .81, h * .69, unit * .128);
  ctx.save();
  ctx.scale(w / 1000, h / 600);
  fill(ctx, '#ffe6ceaa', 'M0 108L159 100 295 109 118 115Z M661 63L960 38 1000 51 1000 69Z');
  fill(ctx, '#ed916f', 'M0 424L113 409 204 430 336 404 451 420 567 411 711 433 851 414 1000 425V600H0Z');
  fill(ctx, '#bd6868', 'M0 431L214 417 327 435 460 421 688 447 870 420 1000 416V600H0Z');
  ctx.restore();
  windows(ctx, w, h, h * .795, unit * .048, false);
  windows(ctx, w, h, h * .91, unit * .089, true);
}

export function roofsMotion(ctx, s, t, _lift, progress) {
  const { width: w, height: h } = s;
  const unit = Math.min(h, w);
  ctx.save();
  ctx.translate(w * (.62 + .26 * progress), h * .665);
  gulls(ctx, t * 1.25, unit / 680, '#6d3648');
  ctx.restore();
  // Track past the near roof as the birds cross the sky in the opposite direction.
  ctx.save();
  ctx.translate(w * (.16 - .10 * progress), h * .83);
  ctx.scale(unit / 600, unit / 600);
  fill(ctx, '#182447', 'M-510 94L24 -9 186 106 251 265H-510Z');
  fill(ctx, '#4e4565', 'M-195 32L24 -9 140 78Z');
  line(ctx, '#272747', 3, 'M0 0V-124 M-36 -99L37 -113 M-24 -90V-111 M-6 -94V-115 M14 -98V-119 M29 -101V-122');
  line(ctx, '#272747', 1.3, 'M0 -97Q-140 -54 -388 -152 M0 -90Q-139 -29 -354 -109');
  ctx.restore();
}

export function trainPaper(ctx, s) {
  const { width: w, height: h, stacked, y } = s;
  const u = Math.min(w, h);
  const sky = wash(ctx, 0, 0, 0, y, '#08132e', '#ff9a63');
  sky.addColorStop(.74, '#363564');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  for(let i=1;i<160;i++) disk(ctx,i%6?'#e7e8ff77':'#fff3c8',w*(i*.618%1),h*(i*i*.3153%1)*.53,.35+(i%4)*.23);
  const mx = w * (stacked ? .78 : .84), my = stacked ? y * .854 : h * .36;
  glow(ctx,mx,my,u*.32,'#ffbe79aa');
  disk(ctx, '#ffe2b9', mx, my, u * .076);
  ctx.save();
  ctx.scale(w / 1000, y / 450);
  fill(ctx, '#d58478', 'M0 389L74 374 230 401 431 371 590 392 720 362 879 408 1000 311V450H0Z');
  fill(ctx, '#904b65', 'M0 372L136 410 316 387 370 409 582 387 729 400 1000 343V450H0Z');
  fill(ctx, '#42385b', 'M0 411L210 382 349 408 569 402 700 416 1000 355V450H0Z');
  ctx.restore();
  // Arches are cut out against the reflection in the gorge.
  const pier = u * .22;
  ctx.fillStyle = wash(ctx, 0, y, 0, h, '#817098', '#192449');
  ctx.fillRect(0, y, w, h - y);
  ctx.fillStyle = '#151f3d';
  ctx.fillRect(0, y, w, u * .027);
  for (let x = -pier * .34; x < w; x += pier) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(pier / 100, pier / 100);
    fill(ctx, '#1a2549', 'M0 7H101V300H90V70C90 2 10 2 10 70V300H0Z');
    line(ctx, '#bb746744', 2, 'M12 220V70C12 36 32 20 50 20');
    ctx.restore();
  }
  ctx.save();
  ctx.scale(w / 1000, h / 600);
  fill(ctx, '#101a37', 'M0 453L76 476 193 526 335 548 616 585 935 489 1000 475V600H0Z');
  ctx.restore();
}

export function trainMotion(ctx, s, _time, _lift, progress) {
  const { width: w, height: h, y } = s;
  const car = Math.min(h * .28, w * .29);
  const front = w * (.32 + .87 * progress);
  ctx.save();
  ctx.translate(front, y);
  ctx.scale(car / 200, car / 200);
  fill(ctx, '#ffedb53d', 'M-4 -11L143 -23 143 -4 -4 -6Z');
  for (let i = 0; i < 7; i++) {
    ctx.save();
    ctx.translate(-200 * i, 0);
    fill(ctx, '#151e35', 'M-202 -20H-10V0H-202Z');
    fill(ctx, '#e36243', i ? 'M-198 -41H-2V-4H-198Z' : 'M-198 -41H-34Q-15 -40 -4 -20L0 -4H-198Z');
    fill(ctx, '#fff1c8', 'M-198 -18H-6L-4 -14H-198Z M-198 -41H-35L-28 -38H-198Z');
    fill(ctx, '#242a48', 'M-198 -36H-28L-8 -21H-198Z');
    for (let j = -185; j <= (i ? -18 : -40); j += 18) {
      ctx.fillStyle = (i * 2 + j) % 5 ? '#ffd592' : '#bc795b';
      ctx.fillRect(j, -33, 12, 10);
    }
    if (!i) disk(ctx, '#fff8c4', -5, -10, 3);
    ctx.restore();
  }
  ctx.restore();
  // Lineside poles are nearer than the train.
  ctx.strokeStyle = '#151e37';
  ctx.lineWidth = Math.max(1, car * .009);
  ctx.beginPath();
  for (let x = w * .08; x < w + car * 2; x += car * 2) {
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - car * .4);
    ctx.lineTo(x + car * .11, y - car * .4);
    ctx.quadraticCurveTo(x + car, y - car * .28, x + car * 2, y - car * .4);
  }
  ctx.stroke();
}
