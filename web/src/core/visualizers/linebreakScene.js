import { cutPaper, fill, glow, wash, paperPlane } from './linebreakPaper.js';
import {
  harbourPaper, harbourMotion, roofsPaper, roofsMotion, trainPaper, trainMotion,
} from './linebreakLandscape.js';
import {
  cranePaper, craneMotion, postcardPaper, postcardMotion, fanPaper, fanMotion, cloudsPaper, cloudsMotion,
} from './linebreakFolds.js';
import {
  balloonPaper, balloonMotion, portholePaper, portholeMotion, recordPaper, recordMotion, pinwheelPaper, pinwheelMotion,
} from './linebreakObjects.js';
import {
  bambooPaper, bambooMotion, koiPaper, koiMotion, foxPaper, foxMotion, snowPaper, snowMotion,
} from './linebreakNature.js';
import {
  lanternsPaper, lanternsMotion, theatrePaper, theatreMotion, planetPaper, planetMotion,
  whalePaper, whaleMotion, fireworksPaper, fireworksMotion,
} from './linebreakNight.js';

/* A folded landscape. Cache the print at the canvas backing resolution. Only
 * the moving parts and lyric ink need the playback clock. */
export const LINEBREAK_INK = Object.freeze({
  paper: '#fffbef', navy: '#172d4b', cobalt: '#204571', coral: '#ad3527',
  quiet: '#45566c', memory: '#596980',
});
const nightInk = Object.freeze({
  navy: '#fff6de', cobalt: '#fffaf0', coral: '#ffb579', quiet: '#ffe3b9', memory: '#c6d9f6',
});
const greenInk = { ...LINEBREAK_INK, navy:'#122f37', cobalt:'#154a4e', quiet:'#224644', memory:'#39565a' };
const warmInk = { ...LINEBREAK_INK, navy:'#362638', cobalt:'#5b2e3a', quiet:'#523441', memory:'#684d52' };
const shots = {
  flight: { paper: flightPaper, motion: flightMotion, zoom: -.055 },
  harbour: { paper: harbourPaper, motion: harbourMotion, zoom: .075, ink: greenInk },
  roofs: { paper: roofsPaper, motion: roofsMotion, ink: warmInk },
  train: { paper: trainPaper, motion: trainMotion, night: true },
  crane: { paper: cranePaper, motion: craneMotion, zoom: .09, night: true },
  fan: { paper: fanPaper, motion: fanMotion, ink: warmInk },
  postcard: { paper: postcardPaper, motion: postcardMotion },
  balloon: { paper: balloonPaper, motion: balloonMotion, zoom: -.04 },
  porthole: { paper: portholePaper, motion: portholeMotion, zoom: .065, night: true },
  record: { paper: recordPaper, motion: recordMotion, night: true },
  pinwheel: { paper: pinwheelPaper, motion: pinwheelMotion },
  bamboo: { paper: bambooPaper, motion: bambooMotion, zoom: .06, ink: greenInk },
  koi: { paper: koiPaper, motion: koiMotion, ink: greenInk },
  fox: { paper: foxPaper, motion: foxMotion, zoom: .045, ink: warmInk },
  snow: { paper: snowPaper, motion: snowMotion, night: true },
  lanterns: { paper: lanternsPaper, motion: lanternsMotion, night: true },
  theatre: { paper: theatrePaper, motion: theatreMotion, night: true },
  planet: { paper: planetPaper, motion: planetMotion, night: true },
  clouds: { paper: cloudsPaper, motion: cloudsMotion },
  whale: { paper: whalePaper, motion: whaleMotion },
  fireworks: { paper: fireworksPaper, motion: fireworksMotion },
};

export function linebreakInk(shot) {
  return shots[shot]?.night ? nightInk : shots[shot]?.ink || LINEBREAK_INK;
}

function orient(ctx, scene) {
  ctx.save();
  if (scene.isRtl) { ctx.translate(scene.width, 0); ctx.scale(-1, 1); }
}

export function paintLinebreakPaper(ctx, scene, low) {
  orient(ctx, scene);
  shots[scene.shot].paper(ctx, scene);
  lightSheet(ctx,scene);
  ctx.restore();
  if (!low) paperGrain(ctx);
}

// Light falls from the upper left. Run once per shot so even large monitors
// get grazing highlights and soft paper folds without a per-frame filter.
function lightSheet(ctx, s) {
  const {width:w,height:h}=s;
  const dark=shots[s.shot].night;
  const light=ctx.createRadialGradient(.42*w,.43*h,0,.42*w,.43*h,Math.hypot(w,h)*.67);
  light.addColorStop(0,dark?'#ffecd106':'#fff9dd11');
  light.addColorStop(.42,'#17254500');
  light.addColorStop(1,dark?'#060d2b99':'#4425404d');
  ctx.fillStyle=light;
  ctx.fillRect(0,0,w,h);
  ctx.save();
  ctx.scale(w/1000,h/600);
  const edge=wash(ctx,0,0,72,55,'#170e3000','#170e3010');
  fill(ctx,edge,'M0 0H183L0 199Z');
  fill(ctx,wash(ctx,807,600,49,46,'#ffffff14','#ffffff00'),'M764 600L1000 383V600Z');
  fill(ctx,wash(ctx,936,67,54,12,'#ffffff00','#ffffff19'),'M794 0H1000V104Z');
  ctx.restore();
}

// A crease sweeps across the new sheet underneath the ink. No old lyric
// bitmap is needed, so jumping straight into a cut gives the same image.
function turnPage(ctx, scene, phase) {
  const x = -1.1 + 2.6 * phase;
  ctx.save();
  ctx.scale(scene.width, scene.height);
  ctx.translate(x, 0);
  ctx.globalAlpha = Math.sin(Math.PI * phase);
  fill(ctx, wash(ctx, -.06, .5, .36, .1, '#17274600', '#17274645'), 'M-.44 0H.47L.19 1H-.3Z');
  fill(ctx, wash(ctx, .3, .5, .36, .1, '#fff6dca1', '#fff6dc00'), 'M.47 0H.86L.41 1H.19Z');
  fill(ctx, '#fff6dc29', 'M.47 0L.19 1 .03 1Z');
  ctx.restore();
}

export function paintLinebreakScene(ctx, paper, scene, frame) {
  const { motion, zoom = 0 } = shots[scene.shot];
  ctx.save();
  // The camera moves around the centre of the sheet. Type stays at native
  // resolution and the illustration moves away from the lyric column.
  if (zoom && !frame.reduced) {
    const scale = 1 + Math.abs(zoom) * (zoom < 0 ? 1 - frame.progress : frame.progress);
    ctx.translate(scene.width * (1 - scale) / 2, scene.height * (1 - scale) / 2);
    ctx.scale(scale, scale);
  }
  ctx.drawImage(paper, 0, 0, scene.width, scene.height);
  orient(ctx, scene);
  const lift = Math.sin(Math.PI * frame.age / 720) ** 2;
  motion(ctx, scene, frame.time, lift, frame.progress, frame.amount);
  if (frame.turn < 1) turnPage(ctx, scene, frame.turn);
  ctx.restore();
  ctx.restore();
}

// A small, deterministic grain tile. No random redraw on pause or seek.
function createGrainTile() {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 128;
  const tc = tile.getContext('2d');
  const pixels = tc.createImageData(128, 128);
  let seed = 3741;
  for (let i = 0; i < pixels.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const v = seed > 0x7fffffff ? 255 : 0;
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = v;
    pixels.data[i + 3] = (seed >>> 26) % 16;
  }
  tc.putImageData(pixels, 0, 0);
  return tile;
}

let grainTile;
function paperGrain(ctx) {
  grainTile ??= createGrainTile();
  ctx.save();
  ctx.resetTransform();
  ctx.fillStyle = ctx.createPattern(grainTile, 'repeat');
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}

function mountains(ctx, scene) {
  const { width, height, stacked } = scene;
  ctx.save();
  ctx.translate(0, height);
  ctx.scale(width / 480, Math.min(width / 300, height / (stacked ? 440 : 330)));
  // Fold lines converge at the distant central valley. The pale ridge can
  // extend behind a caption, the dark facets stay below the type area.
  fill(ctx, '#d4deda', 'M0 -89L65 -64 102 -70 224 -39 307 -62 348 -62 406 -98 432 -89 480 -132V0H0Z');
  fill(ctx, '#b1c7d8', 'M0 -89L97 -51 102 -70 138 -59 123 -62 240 -30H0Z M263 -36L406 -98 386 -67 480 -132V0H263Z');
  fill(ctx, '#8caed3', 'M0 -76L161 -45 68 -55 0 -25Z M251 -36L402 -95 348 -60 480 -120V0Z');
  fill(ctx, wash(ctx, 0, -80, 0, 80, '#5e92cb', '#3465b0'),
    'M0 -68L243 -28 310 0H0Z M170 -6L461 -104 428 -61 480 -72V0H170Z');
  cutPaper(ctx, wash(ctx,0,-81,0,90,'#316393','#112d61'), 'M0 -68L157 -18 54 -21 0 -39Z M170 -6L461 -104 374 -45 480 -48V0H170Z');
  cutPaper(ctx, '#112b56', 'M0 -42L213 0H0Z M243 0L480 -84V0Z');
  fill(ctx, wash(ctx, 0, 0, 480, -60, '#315ca7', '#1e4b9f'), 'M480 -60L311 0H480Z M0 -40L76 0H0Z');
  fill(ctx, '#f47753', 'M480 -90L370 -42 480 -82Z');
  fill(ctx, '#ffefd5', 'M0 -69L184 -37 0 -67Z M163 -4L462 -105 452 -100Z M282 -13L480 -84 480 -82Z');
  // Narrow, parallel ink strokes stay on the shadow side of each fold.
  ctx.beginPath();
  for (let i = 0; i < 21; i++) {
    ctx.moveTo(455 - i * 4, -101 + i * 1.4);
    ctx.lineTo(399 - i * 5, -65 + i * 1.76);
    ctx.moveTo(i * 3, -41 + i * .61);
    ctx.lineTo(i * 4 + 59, -12 + i * .46);
  }
  ctx.strokeStyle = 'rgba(13,35,74,.42)';
  ctx.lineWidth = .45;
  ctx.stroke();
  ctx.restore();
}

function flightPaper(ctx, scene) {
  const { width, height, x, y, span } = scene;
  ctx.fillStyle = wash(ctx, 0, 0, width * .18, height, '#acd5e3', '#ffe6b9');
  ctx.fillStyle.addColorStop(.55, LINEBREAK_INK.paper);
  ctx.fillRect(0, 0, width, height);
  glow(ctx,x,y,span*.95,'#ffce7fae');
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(span / 140, span / 140);
  ctx.beginPath();
  ctx.arc(10, -14, 57, 0, Math.PI * 2);
  ctx.fillStyle = wash(ctx, 0, -71, 0, 114, '#ef4a30', '#ffcc73');
  ctx.fill();
  fill(ctx, '#fff9e9', 'M-97 -20L-25 -23 -5 -21 -55 -19Z M24 10L93 7 109 10 39 12Z M-42 22L61 19 44 23Z');
  fill(ctx, '#e2cdb2', 'M-81 -14L-42 -15 -55 -14Z M33 27L99 25 81 27Z');
  ctx.restore();
  mountains(ctx, scene);
}

function flightMotion(ctx, scene, time, lift, _progress, amount) {
  const { height, x, y, span, stacked } = scene;
  const ms = time * 1000;
  const phase = ms / 1810;
  const rise = 6 * Math.sin(phase) + 6 * amount + 3 * lift;
  const glide = 4 * Math.sin(phase * .73) + 2 * amount;
  ctx.save();
  ctx.translate(x, y);
  const unit = span / 140;
  ctx.scale(unit, unit);
  ctx.save();
  ctx.strokeStyle = '#415e89';
  ctx.lineWidth = .95;
  ctx.setLineDash([2.6, 3.5]);
  ctx.lineDashOffset = -ms / 130;
  ctx.beginPath();
  ctx.moveTo(-27 + glide, 34 - rise);
  if (stacked) {
    ctx.bezierCurveTo(-99, 74, -115, -24, -75, 11);
    ctx.bezierCurveTo(-44, 44, -136, 54, -x / unit, 4);
  } else {
    ctx.bezierCurveTo(-54, 119, -105, 67, -69, 57);
    ctx.bezierCurveTo(-24, 45, -31, (height * .83 - y) / unit, -x * .39 / unit, (height * .89 - y) / unit);
  }
  ctx.stroke();
  ctx.restore();
  ctx.translate(glide, -rise);
  ctx.rotate(-.038 * Math.cos(phase) - .045 * amount - .025 * lift);
  ctx.save();
  ctx.translate(2,9+.31*rise);
  fill(ctx,'#23355822','M-70 -4L70 -46 14 47 -9 17 -27 34 -29 9Z');
  ctx.restore();
  paperPlane(ctx);
  ctx.restore();
}
