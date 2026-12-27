export function wash(ctx, x, y, w, h, a, b) {
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, a);
  g.addColorStop(1, b);
  return g;
}

export function fill(ctx, color, path) {
  ctx.fillStyle = color;
  ctx.fill(new Path2D(path));
}

export function line(ctx, color, width, path) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke(new Path2D(path));
}

export function disk(ctx, color, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

export function sky(ctx, scene, top, bottom) {
  ctx.fillStyle = wash(ctx, 0, 0, 0, scene.height, top, bottom);
  ctx.fillRect(0, 0, scene.width, scene.height);
}

export function glow(ctx, x, y, radius, color) {
  const fade = ctx.createRadialGradient(x, y, 0, x, y, radius);
  fade.addColorStop(0, color);
  fade.addColorStop(1, color.slice(0, 7) + '00');
  ctx.fillStyle = fade;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

// Use only while baking the stationary sheets. Canvas shadows are in
// backing pixels, independent of the local coordinate system.
export function cutPaper(ctx, color, path, depth = 1) {
  const offset = Math.min(ctx.canvas.width,ctx.canvas.height) * .013 * depth;
  ctx.save();
  ctx.shadowColor = '#17163757';
  ctx.shadowOffsetY = offset;
  ctx.shadowOffsetX = offset * .42;
  ctx.shadowBlur = offset * 1.8;
  fill(ctx,color,path);
  ctx.restore();
}

// Drawing units for a folded object are based on a 200-unit sheet.
export function sheet(ctx, x, y, span, angle = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(span / 200, span / 200);
  if (angle) ctx.rotate(angle);
}

export function paperPlane(ctx) {
  // Back wing, valley fold, warm underside, then the near wing.
  fill(ctx, '#1b3c86', 'M-70 -4L70 -46 14 47 -9 17 -27 34 -29 9Z');
  fill(ctx, wash(ctx, -69, -5, 104, -19, '#528bda', '#3265bb'), 'M-70 -4L70 -46 -29 9Z');
  fill(ctx, '#122e61', 'M-29 9L70 -46 -27 34Z');
  fill(ctx, '#fff4d9', 'M-26 28L-17 11 70 -46Z');
  fill(ctx, '#eb5b3e', 'M-27 34L-17 11 -8 17Z');
  fill(ctx, wash(ctx, -12, 13, 63, -57, '#214799', '#346dca'), 'M-17 11L70 -46 14 47Z');
  fill(ctx, '#fff8e0', 'M-57 -7L70 -46 -57 -5Z M-17 11L70 -46 -16 12Z');
  fill(ctx, '#142c621f', 'M-17 11L70 -46 -4 26Z');
}
