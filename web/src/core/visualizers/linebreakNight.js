import { cutPaper, disk, fill, glow, line, sheet, sky, wash } from './linebreakPaper.js';

function stars(ctx, s) {
  for (let i = 1; i < 175; i++) {
    disk(
      ctx,
      i % 5 ? '#f9d59c88' : '#fffac9',
      s.width * ((i * 0.618) % 1),
      s.height * ((i * i * 0.423) % 1),
      0.4 + (i % 3) * 0.45
    );
  }
}

export function lanternsPaper(ctx, s) {
  sky(ctx, s, '#19183d', '#78304a');
  glow(ctx,s.width*.53,s.height*.05,s.height*.41,'#ff94425e');
  stars(ctx, s);
  ctx.save();
  ctx.scale(s.width / 1000, s.height / 600);
  line(ctx, '#f9aa6894', 1.6, 'M0 19Q479 151 1000 19');
  fill(ctx, '#341a36', 'M0 494L159 563 227 554 371 593 690 554 803 567 1000 499V600H0Z');
  fill(ctx, '#211631', 'M0 555L94 547 349 600H0Z M683 600L917 541 1000 538V600Z');
  ctx.restore();
}

export function lanternsMotion(ctx, s, t, lift) {
  const { width: w, height: h } = s;
  const count = s.stacked ? 5 : 9;
  for (let i = 0; i < count; i++) {
    const p = (i + 0.5) / count;
    const span = Math.min(w / count, h * 0.218) * (i % 2 ? 0.71 : 0.92);
    const y = (0.032 + 0.44 * p * (1 - p)) * h;
    sheet(ctx, w * p, y, span, 0.105 * Math.sin(t * 1.62 + i * 0.78) + lift * 0.04);
    line(ctx, '#ffc47c', 2, 'M0 0V46 M0 140V182');
    glow(ctx,0,90,150,'#ff9a41a6');
    fill(ctx, '#d6433c', 'M-30 35H30L65 59 71 95 55 131 24 147H-24L-55 131 -71 95 -65 59Z');
    fill(ctx, '#ff7945', 'M-30 35H30L44 81 24 147H-24L-44 81Z');
    fill(ctx, '#ffd372', 'M-11 35H11L21 85 9 147H-9L-21 85Z');
    fill(ctx, '#f5b055', 'M-32 28H32V38H-32Z M-26 141H26V152H-26Z M-4 164H4L9 202H-9Z');
    line(ctx, '#be4237', 2, 'M-65 59H65 M-71 95H71 M-55 131H55');
    ctx.restore();
  }
}

export function theatrePaper(ctx, s) {
  sky(ctx, s, '#160e29', '#721e35');
  const { width: w, height: h } = s;
  glow(ctx,w*.5,h*.91,w*.53,'#d947354d');
  stars(ctx,s);
  ctx.save();
  ctx.scale(w / 1000, h / 600);
  fill(ctx, '#822c3c', 'M0 540Q500 500 1000 540V600H0Z');
  fill(ctx, '#b95344', 'M0 565Q500 519 1000 565V577Q500 539 0 577Z');
  for (const side of [1, -1]) {
    ctx.save();
    if (side < 0) {
      ctx.translate(1000, 0);
      ctx.scale(-1, 1);
    }
    const reach = s.stacked ? 116 : 175;
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = wash(ctx, reach - i * 28 - 32, 0, 35, 0, '#641831', '#d34841');
      ctx.beginPath();
      ctx.moveTo(reach - i * 28, 0);
      ctx.quadraticCurveTo(reach - i * 28 - 83, 403, reach - i * 28 - 7, 600);
      ctx.lineTo(0, 600);
      ctx.lineTo(0, 0);
      ctx.fill();
    }
    line(ctx, '#ffb55c', 5, 'M0 403L134 378');
    ctx.restore();
  }
  cutPaper(ctx, wash(ctx,0,0,0,74,'#4f1127','#d54033'), 'M0 0H1000V27Q796 93 621 36Q500 79 379 36Q210 93 0 27Z');
  line(ctx,'#f6a45c',2.3,'M0 27Q210 93 379 36Q500 79 621 36Q796 93 1000 27');
  ctx.restore();
  for (let i = 0; i < 34; i++) disk(ctx, '#ffdb7a', (w * (i + 0.5)) / 34, h * 0.94, Math.min(w, h) * 0.0048);
}

export function theatreMotion(ctx, s, t, _lift, _progress, amount) {
  ctx.save();
  ctx.scale(s.width / 1000, s.height / 600);
  for (const side of [1, -1]) {
    ctx.save();
    ctx.translate(500 + 300 * side, 28);
    ctx.rotate(side * (0.42 + 0.21 * Math.sin(t * 0.62 + side)));
    const beam = wash(ctx, 0, 0, 0, 620, '#ffe4a531', '#ffbb7404');
    fill(ctx, beam, 'M-15 0H15L159 662H-159Z');
    disk(ctx, '#ffe7a5', 0, 0, 7 + 2 * amount);
    ctx.restore();
  }
  ctx.restore();
}

export function planetPaper(ctx, s) {
  sky(ctx, s, '#151537', '#564183');
  glow(ctx,s.width*.54,s.height*.89,s.height*.47,'#ffc783a6');
  glow(ctx,s.width*.78,s.height*.6,s.height*.57,'#9e52f739');
  stars(ctx, s);
  const { width: w, height: h } = s;
  const span = Math.min(h * 0.97, w * 0.89);
  sheet(ctx, w * 0.54, h * 0.91, span, -0.16);
  const ring = (color, r, thick) => {
    ctx.beginPath();
    ctx.ellipse(0, 0, r, r * 0.185, 0, 0, Math.PI * 2);
    ctx.lineWidth = thick;
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  ring('#9c72c4', 132, 6);
  ring('#ffd9a3', 151, 1.1);
  disk(ctx, wash(ctx, 0, -57, 0, 109, '#ffd197', '#944a80'), 0, 0, 57);
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, 57, 0, Math.PI * 2);
  ctx.clip();
  fill(ctx, '#df7975', 'M-58 -37Q0 -22 58 -37V-17Q0 0 -58 -17Z M-58 -10Q0 1 58 -10V-5Q0 6 -58 -5Z');
  fill(ctx, '#63396993', 'M0 -57Q71 -19 -37 56H62V-57Z');
  ctx.restore();
  ctx.beginPath();
  ctx.rect(-160, 0, 320, 46);
  ctx.clip();
  ring('#ffdab7', 132, 6);
  ring('#ff886c', 122, 3);
  ring('#ffd9a3', 151, 1.1);
  ctx.restore();
}

export function planetMotion(ctx, s, t) {
  const { width: w, height: h } = s;
  for (let i = 0; i < 3; i++) {
    const p = (t * 0.18 + i * 0.38) % 1;
    sheet(ctx, w * (1.16 - p * 1.4), h * (0.02 + 0.31 * i + 0.29 * p), Math.min(w, h) * 0.43, -0.21);
    fill(ctx, wash(ctx, 0, 0, 123, 0, '#ffdda58a', '#ffdda500'), 'M0 0L123 -1V2Z');
    disk(ctx, '#fff5d6', 0, 0, 1.6);
    ctx.restore();
  }
}

/* Two wide instrumental shots. There is no typography over these planes. */
export function whalePaper(ctx, s) {
  sky(ctx, s, '#3998aa', '#0c254b');
  glow(ctx,s.width*.51,0,s.height*.64,'#a5f9dcaa');
  ctx.save();
  ctx.scale(s.width / 1000, s.height / 600);
  fill(ctx, '#a5f1dc2b', 'M204 0L43 481 401 0Z M448 0L351 207 601 0Z M681 0L313 600 800 0Z');
  fill(ctx, '#a3e4df66', 'M0 0H1000V42L798 23 691 47 473 24 280 53 83 25 0 32Z');
  fill(ctx, '#0f3256', 'M0 452L157 466 318 531 463 544 723 522 908 450 1000 413V600H0Z');
  fill(ctx, '#0c2347', 'M0 476L147 526 557 600H0Z M438 600L1000 479V600Z');
  ctx.restore();
}

export function whaleMotion(ctx, s, t, _lift, progress) {
  const { width: w, height: h } = s;
  for (let i = 1; i < 32; i++) {
    ctx.beginPath();
    ctx.arc(w * ((i * 0.618) % 1), h * (1 - ((i * 0.37 + t * 0.043) % 1)), 2 + (i % 6), 0, 2 * Math.PI);
    ctx.strokeStyle = '#bdf4e897';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  sheet(
    ctx,
    w * (0.29 + 0.43 * progress),
    h * (0.5 + 0.047 * Math.sin(t * 0.67)),
    Math.min(w * 0.64, h * 0.96),
    -0.095 + 0.06 * Math.cos(t * 0.81)
  );
  ctx.save();
  ctx.translate(-58, 7);
  ctx.rotate(0.15 * Math.sin(t * 1.2));
  fill(ctx, '#3272a2', 'M12 -7L-23 -16 -54 -35 -30 -4 -54 11 -24 8 8 11Z');
  fill(ctx, '#9bd5e0', 'M-54 -35L-23 -16 12 -7 -20 -9Z M-30 -4L-54 11 -12 3Z');
  ctx.restore();
  fill(ctx, '#3178af', 'M-72 1L-28 -7 22 -33 80 -27 99 -3 84 17 37 32 -14 18Z');
  fill(ctx, '#99d9e2', 'M-28 -7L22 -33 80 -27 99 -3 49 -18Z');
  fill(ctx, '#19497c', 'M-72 1L15 -5 66 12 99 -3 84 17 37 32 -14 18Z');
  fill(ctx, '#ffeed2', 'M-72 1L24 21 84 17 37 32 -14 18Z');
  fill(ctx, '#5eb5cd', 'M20 6L-27 49 2 38 34 14Z');
  fill(ctx, '#122f5c', 'M20 6L-27 49 2 13Z');
  disk(ctx, '#102747', 69, 1, 2.6);
  disk(ctx, '#fff4ce', 69.6, 0.3, 0.8);
  ctx.restore();
}

export function fireworksPaper(ctx, s) {
  sky(ctx, s, '#161636', '#67375c');
  stars(ctx, s);
  const { width: w, height: h } = s;
  for (let i = 0; i < 59; i++) {
    const y = h * (0.82 + 0.061 * Math.cos(17 * i) + 0.045 * Math.sin(i * 0.51));
    ctx.fillStyle = '#151d3c';
    ctx.fillRect((w * i) / 59, y, w / 59 + 1, h - y);
    ctx.fillStyle = '#f9af69';
    for (let row = 0; row < 4; row++)
      if ((row + i) % 3) ctx.fillRect((w * (i + 0.36)) / 59, y + h * 0.02 * (row + 1), w * 0.004, h * 0.008);
  }
}

export function fireworksMotion(ctx, s, t) {
  const { width: w, height: h } = s;
  for (let i = 0; i < 5; i++) {
    const p = (t * 0.28 + 0.41 * i) % 1;
    const radius = Math.min(w, h) * (0.14 + 0.15 * (i % 2)) * (1 - (1 - p) ** 3);
    sheet(ctx, w * (0.14 + i * 0.18), h * (0.32 + 0.18 * Math.cos(i * 7.8) + 0.18 * p * p), radius * 2, 0.3 * i);
    ctx.globalAlpha = Math.min(1, p * 6, (1 - p) * 2);
    for (let k = 0; k < 24; k++) {
      ctx.rotate(Math.PI / 12);
      const length = 100 - (k % 3) * 12;
      const r = length * (0.23 + 0.72 * p);
      ctx.fillStyle = k % 2 ? '#ffeda2' : ['#ff8960', '#92eada', '#f8b1ce'][i % 3];
      ctx.beginPath();
      ctx.moveTo(r, 0);
      ctx.lineTo(length, 2.8);
      ctx.lineTo(length - 4, -2.2);
      ctx.fill();
      disk(ctx, '#fff2b4', length + 8, 0, 1.65);
    }
    ctx.restore();
  }
}
