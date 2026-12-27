import { clamp, mix, smooth } from './echoPlate.js';

const tau = Math.PI * 2;
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const double = n => String(n).padStart(2, '0');
export function timeCode(seconds) {
  const n = Math.floor(Math.max(0, seconds));
  return double(Math.floor(n / 60)) + ':' + double(n % 60);
}

// Keep a distinct bent trail for each return. A same-place repeat makes a
// little loop rather than collapsing to a zero-length segment.
function bend(a, b, pass, scale) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const sign = pass % 2 ? -1 : 1;
  if (!dx && !dy) {
    const r = scale * 44 * sign;
    return [a, { x: a.x + r, y: a.y - 1.8 * r }, { x: a.x - r, y: a.y - 1.8 * r }, b];
  }
  const width = scale * (pass % 3 === 2 ? .33 : .24) * sign;
  return [a,
    { x: a.x + dx * .37 - dy * width, y: a.y + dy * .37 + dx * width },
    { x: b.x - dx * .29 + dy * width * .86, y: b.y - dy * .29 - dx * width * .86 },
    b];
}

const blend = (a, b, t) => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) });
function cut([a, b, c, d], t) {
  const u = blend(a, b, t), v = blend(b, c, t), w = blend(c, d, t);
  const j = blend(u, v, t);
  return [a, u, j, blend(j, blend(v, w, t), t)];
}

// Bound the actual cubic rather than its wider control polygon.
function curveBounds(segment, axis) {
  const [a, b, c, d] = segment.map(point => point[axis]);
  const u = -a + 3 * b - 3 * c + d, v = 2 * (a - 2 * b + c), s = b - a;
  const delta = v * v - 4 * u * s;
  const roots = Math.abs(u) < 1e-7 ? (Math.abs(v) < 1e-7 ? [] : [-s / v])
    : delta < 0 ? [] : [(-v - Math.sqrt(delta)) / (2 * u), (-v + Math.sqrt(delta)) / (2 * u)];
  return [a, d, ...roots.filter(t => t > 0 && t < 1).map(t => cut(segment, t)[3][axis])];
}

export function planEchoTrail(route, points, small) {
  const chain = route.cues.length ? route.visits.map(visit => points[visit.place]) : points;
  const curves = [];
  const bounds = { l: Infinity, r: -Infinity, t: Infinity, b: -Infinity };
  const include = (xs, ys) => {
    bounds.l = Math.min(bounds.l, ...xs);
    bounds.r = Math.max(bounds.r, ...xs);
    bounds.t = Math.min(bounds.t, ...ys);
    bounds.b = Math.max(bounds.b, ...ys);
  };
  for (const point of points) include([point.x], [point.y]);
  for (let i = 0; i < chain.length - 1; i++) {
    const segment = bend(chain[i], chain[i + 1], i, small ? .77 : 1);
    include(curveBounds(segment, 'x'), curveBounds(segment, 'y'));
    curves.push(segment);
  }
  return { curves, bounds };
}

export function fitEchoCamera(bounds, box, focus, targetZoom) {
  const inset = span => Math.min(15, span * .22);
  const x = inset(box.w), y = inset(box.h);
  const zoom = Math.min(targetZoom, (box.w - 2 * x) / Math.max(1, bounds.r - bounds.l),
    (box.h - 2 * y) / Math.max(1, bounds.b - bounds.t));
  const shift = (lo, hi, aim, start, span, pad) =>
    Math.max(start + pad - lo * zoom, Math.min(start + span - pad - hi * zoom, aim));
  return {
    zoom,
    dx: shift(bounds.l, bounds.r, focus ? box.x + box.w / 2 - focus.x * zoom : 0, box.x, box.w, x),
    dy: shift(bounds.t, bounds.b, focus ? box.y + box.h / 2 - focus.y * zoom : 0, box.y, box.h, y),
  };
}

function trace(path, [a, b, c, d]) {
  path.moveTo(a.x, a.y);
  path.bezierCurveTo(b.x, b.y, c.x, c.y, d.x, d.y);
}

function disc(ctx, at, r, fill, stroke, width = 1) {
  ctx.beginPath();
  ctx.arc(at.x, at.y, r, 0, tau);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

function compass(ctx, x, y, r, paper) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = .91;
  const origin = { x: 0, y: 0 };
  disc(ctx, origin, r, paper.paper, paper.ink, .75);
  disc(ctx, origin, r * .8, null, paper.ink, .55);
  for (let i = 0; i < 32; i++) {
    ctx.rotate(tau / 32);
    ctx.strokeStyle = paper.ink;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(0, -r * (i % 4 ? .91 : .77));
    ctx.stroke();
  }
  for (let i = 0; i < 8; i++) {
    const n = i % 2 ? .67 : i === 0 ? 1.2 : 1.1;
    ctx.fillStyle = i === 0 ? paper.accent : paper.ink;
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = .8;
    ctx.beginPath();
    ctx.moveTo(-r * .14, 0);
    ctx.lineTo(0, -r * n);
    ctx.lineTo(0, 0);
    ctx.fill();
    ctx.lineTo(r * .14, 0);
    ctx.lineTo(0, -r * n);
    ctx.stroke();
    ctx.rotate(tau / 8);
  }
  disc(ctx, origin, r * .13, paper.paper, paper.ink);
  ctx.fillStyle = paper.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.font = 'bold ' + Math.round(r * .52) + 'px Georgia,serif';
  ctx.fillText('N', 0, -r * 1.23);
  ctx.restore();
}

function shorten(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text;
  let head = '';
  for (const part of segmenter ? segmenter.segment(text) : text) {
    const next = head + (segmenter ? part.segment : part);
    if (ctx.measureText(next + '…').width > max) break;
    head = next;
  }
  const lastSpace = head.lastIndexOf(' ');
  return (lastSpace > head.length * .55 ? head.slice(0, lastSpace) : head) + '…';
}

function intersects(a, b) {
  return a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
}

function placeLabel(ctx, pin, text, size, max, box, obstacles, p, hot) {
  ctx.font = (hot ? 'bold ' : '') + size + 'px Georgia,"Noto Serif SC",SimSun,serif';
  const label = shorten(ctx, text, max);
  const half = ctx.measureText(label).width * .5;
  const pad = hot ? 28 : 25;
  const room = size * .73;
  for (const [dx, dy] of [[0, -1], [0, 1], [1, 0], [-1, 0]]) {
    const x = pin.x + dx * (half + pad), y = pin.y + dy * (room + pad);
    const rect = { l: x - half - 6, r: x + half + 6, t: y - room, b: y + room };
    if (rect.l < box.x || rect.r > box.x + box.w || rect.t < box.y || rect.b > box.y + box.h) continue;
    if (obstacles.some(o => o.id !== pin.id && intersects(rect, o))) continue;
    obstacles.push(rect);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = hot ? 5 : 4;
    ctx.strokeStyle = p.paper;
    ctx.strokeText(label, x, y);
    ctx.fillStyle = hot ? p.accent : p.ink;
    ctx.fillText(label, x, y);
    break;
  }
}

// A geometric camera keyed to media time, not rAF frames or prior state.
// Seeks, pause and posters all use the same projection.
function project(model) {
  const { at, points, route, ms, box, follow, duration, trailPlan } = model;
  const idx = route.cues[at]?.visit ?? 0;
  const timeRoute = !route.cues.length;
  const visit = route.visits[idx];
  const next = route.visits[idx + 1];
  let progress = 0, current = idx;
  if (timeRoute) {
    const fraction = duration > 0 ? clamp(ms / duration) : 0;
    const step = fraction * (points.length - 1);
    current = Math.min(points.length - 2, Math.floor(step));
    progress = step - current;
  } else if (visit && next && at >= 0) {
    progress = clamp((ms - visit.start) / Math.max(1, next.start - visit.start));
  }
  const home = timeRoute ? current : visit.place;
  if (model.reduced && !(timeRoute && current === points.length - 2 && progress >= 1)) progress = 0;
  // Fit the whole physical trail (including returns) at both ends of
  // camera motion. Interpolating the affine transform preserves that fit.
  const stop = i => timeRoute ? points[i] : points[route.visits[i]?.place];
  const cameraAt = n => {
    const focus = follow ? stop(n) : null;
    return fitEchoCamera(trailPlan.bounds, box, focus, focus ? (box.w < 500 ? 1.72 : 1.54) : 1);
  };
  const from = cameraAt(current), to = cameraAt(current + 1);
  const ease = smooth((progress - .1) / .9);
  const dx = mix(from.dx, to.dx, ease);
  const dy = mix(from.dy, to.dy, ease);
  const zoom = mix(from.zoom, to.zoom, ease);
  return { current, home, progress, zoom, dx, dy, timeRoute,
    pins: points.map(({ x, y }) => ({ x: x * zoom + dx, y: y * zoom + dy })) };
}

function trail(ctx, model, camera) {
  const { paper: p, small, trailPlan: { curves } } = model;
  const { current, progress, timeRoute, zoom, dx, dy } = camera;
  const future = new Path2D(), past = new Path2D();
  let tip;
  const ink = small ? 2.15 : 3;
  const directions = new Path2D();
  for (let n = 0; n < curves.length; n++) {
    const segment = curves[n].map(({ x, y }) => ({ x: x * zoom + dx, y: y * zoom + dy }));
    if (n >= current) trace(future, segment);
    if ((n < current || model.fullTrail) && curves.length < 31 && !timeRoute) {
      const t = n % 2 ? .33 : .66;
      const a = cut(segment, t)[3], b = cut(segment, t + .03)[3];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d > 2) {
        const u = (b.x - a.x) / d, v = (b.y - a.y) / d;
        directions.moveTo(a.x - 5 * u + 4 * v, a.y - 5 * v - 4 * u);
        directions.lineTo(a.x + u, a.y + v);
        directions.lineTo(a.x - 5 * u - 4 * v, a.y - 5 * v + 4 * u);
      }
    }
    if (n < current || model.fullTrail && !timeRoute) trace(past, segment);
    if (n === current) {
      const visited = cut(segment, progress);
      tip = visited[3];
      if (!model.fullTrail || timeRoute) trace(past, visited);
    }
  }
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.strokeStyle = p.paper;
  ctx.lineWidth = ink + 2;
  ctx.stroke(future);
  ctx.setLineDash([2, 5]);
  ctx.strokeStyle = p.path;
  ctx.lineWidth = ink * .6;
  ctx.stroke(future);
  ctx.setLineDash([]);
  ctx.strokeStyle = p.paper;
  ctx.lineWidth = ink + 2.8;
  ctx.stroke(past);
  ctx.strokeStyle = p.accent;
  ctx.lineWidth = ink;
  ctx.stroke(past);
  ctx.lineWidth = 1.9;
  ctx.stroke(directions);
  if (tip) {
    disc(ctx, tip, ink * 2, p.wash, p.accent, 1.7);
    disc(ctx, tip, ink, p.accent);
  }
}

function stops(ctx, model, camera, obstacles) {
  const { route, paper: p, box, labels, small, interactive, at, offset } = model;
  const { pins, home, current, timeRoute } = camera;
  const visible = [];
  if (timeRoute) {
    pins.forEach((pin, i) => disc(ctx, pin, small ? 2 : 3, i <= current ? p.accent : p.ink, p.paper, 1.2));
    return visible;
  }
  const priority = new Set([home, route.visits[current - 1]?.place, route.visits[current + 1]?.place]);
  for (const place of route.places) if (place.visits.length > 1) priority.add(place.id);
  for (const place of route.places) priority.add(place.id);
  for (const id of priority) {
    if (id == null) continue;
    const pin = pins[id], { x, y } = pin;
    if (x < box.x + 9 || x > box.x + box.w - 9 || y < box.y + 8 || y > box.y + box.h - 8) continue;
    const radius = interactive ? 22 : 13;
    const rect = { id, l: x - radius, r: x + radius, t: y - radius, b: y + radius };
    const place = route.places[id];
    const revisited = place.visits.length > 1;
    const hot = id === home && at >= 0;
    if (obstacles.some(o => intersects(rect, o)) || visible.length >= 38) {
      disc(ctx, pin, 3, hot ? p.accent : p.ink, p.paper, 1);
      continue;
    }
    visible.push({ ...pin, id, hot, revisited });
    obstacles.push(rect);
  }
  for (const pin of visible) {
    const { id, hot, revisited } = pin;
    const r = (hot ? 13.5 : 9.8) * (small ? .82 : 1);
    const ink = hot || revisited ? p.accent : p.ink;
    if (revisited) disc(ctx, pin, r + (hot ? 5 : 4), p.paper, ink, 1.25);
    if (hot) {
      const ring = r + (revisited ? 9 : 6);
      disc(ctx, pin, ring, null, p.paper, 4.4);
      disc(ctx, pin, ring, null, p.accent, 1.7);
    }
    disc(ctx, pin, r, hot ? p.accent : p.paper, hot ? p.paper : ink, 1.9);
    ctx.fillStyle = hot ? p.wash : ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold ' + Math.max(9, Math.round(r * .91)) + 'px Consolas,monospace';
    ctx.fillText(double(id + 1), pin.x, pin.y + .5, r * 1.68);
  }
  if (!labels) return visible;
  const max = Math.min(box.w * (small ? .52 : .34), small ? 140 : 230);
  for (const pin of visible.slice(0, small ? 5 : 13)) {
    const place = route.places[pin.id];
    const visit = route.visits[pin.hot ? current : place.visits[0]];
    const tag = pin.hot ? (pin.revisited ? '↺ ' + (visit.pass + 1) + '  ·  ' : '') +
      timeCode((route.cues[at].start - offset) / 1000) : place.title;
    placeLabel(ctx, pin, tag, small ? 13 : 16, max, box, obstacles, p, pin.hot);
  }
  return visible;
}

export function paintEcho(ctx, model) {
  const { width: w, height: h, box, plate, paper: p, small } = model;
  const camera = project(model);
  const { zoom, dx, dy } = camera;
  ctx.fillStyle = p.paper;
  ctx.fillRect(0, 0, w, h);
  // If fitting squeezes the ink below 1×, the terrain still covers the stage.
  const terrainZoom = Math.max(1, zoom);
  ctx.drawImage(plate, Math.min(0, Math.max(w * (1 - terrainZoom), dx)),
    Math.min(0, Math.max(h * (1 - terrainZoom), dy)), w * terrainZoom, h * terrainZoom);
  const wash = ctx.createLinearGradient(0, 0, 0, h);
  wash.addColorStop(0, p.paper + 'aa');
  wash.addColorStop(clamp(box.y / h), p.paper + '16');
  wash.addColorStop(clamp((box.y + box.h * .87) / h), p.paper + '08');
  wash.addColorStop(clamp((box.y + box.h + 26) / h), p.paper + 'e8');
  wash.addColorStop(1, p.paper);
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, w, h);
  const obstacles = [];
  const r = small ? 14 : 22;
  const rose = { x: box.x + r + 6, y: box.y + r * 1.9 + 3 };
  const showRose = box.w > 236 && box.h > r * 5 &&
    camera.pins.every(v => Math.hypot(v.x - rose.x, v.y - rose.y) > r * 2 + 16);
  if (showRose) obstacles.push({ l: rose.x - r - 5, r: rose.x + r + 5, t: box.y, b: rose.y + r + 8 });
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, box.y - 15, w, box.h + 29);
  ctx.clip();
  trail(ctx, model, camera);
  const visible = stops(ctx, model, camera, obstacles);
  if (showRose) compass(ctx, rose.x, rose.y, r, p);
  ctx.restore();
  return visible;
}
