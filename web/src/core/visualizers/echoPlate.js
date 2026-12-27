/* A small engraved terrain plate. Build once per size / song / paper change;
   no textures to fetch or GPU context to keep alive. */
import { randomStream } from './echoRoute.js';
import { contourPaths, heights } from './echoRelief.js';

export const papers = {
  atlas: {
    paper: '#f1ecd9', ink: '#203e36', quiet: '#466057', ridge: '#416c50',
    coast: '#336b6b', water: '#7cbdb8', shelf: '#bbd9c5', peak: '#88a97a',
    accent: '#a3291b', sung: '#783c28', waiting: '#53695f', wash: '#fff7de', path: '#345950',
  },
  blue: {
    paper: '#112c3a', ink: '#f8efd4', quiet: '#c4d9d6', ridge: '#8fc1b3',
    coast: '#5eb6c2', water: '#062033', shelf: '#11465a', peak: '#3e6461',
    accent: '#ffba81', sung: '#edc9a6', waiting: '#8aa6ab', wash: '#0a2634', path: '#cae5db',
  },
  ochre: {
    paper: '#fae9cf', ink: '#462f27', quiet: '#745042', ridge: '#9a5a34',
    coast: '#7f5d5b', water: '#a59f9a', shelf: '#d2cac1', peak: '#d29258',
    accent: '#96281a', sung: '#854527', waiting: '#735f56', wash: '#fff3d9', path: '#71463c',
  },
};
export const clamp = n => Math.min(1, Math.max(0, n));
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = t => clamp(t) ** 2 * (3 - 2 * clamp(t));

function rgb(hex) {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
}

function hillshade(ctx, field, nx, ny, w, h, p) {
  const [water, shelf, paper, peak] = [p.water, p.shelf, p.paper, p.peak].map(rgb);
  const temp = document.createElement('canvas');
  temp.width = nx + 1;
  temp.height = ny + 1;
  const shade = temp.getContext('2d');
  const img = shade.createImageData(nx + 1, ny + 1);
  const pixels = img.data;
  for (let i = 0; i < field.length; i++) {
    const height = field[i];
    const sea = height < 0;
    const low = sea ? water : paper, high = sea ? shelf : peak;
    const t = sea ? smooth(1 + height / .35) : Math.floor(smooth((height - .04) / .62) * 11) / 11;
    const east = i % (nx + 1) === nx ? height : field[i + 1];
    const slope = (field[i + nx + 1] ?? height) + east - height * 2;
    const light = sea ? 0 : Math.min(14, Math.max(-17, slope * 175));
    for (let c = 0; c < 3; c++) pixels[i * 4 + c] = mix(low[c], high[c], t) + light;
    pixels[i * 4 + 3] = 255;
  }
  shade.putImageData(img, 0, 0);
  ctx.drawImage(temp, .5, .5, nx, ny, 0, 0, w, h);
  temp.width = temp.height = 0;
}

function contours(ctx, z, nx, ny, w, h, p, relief, low) {
  const paths = contourPaths(z, nx, ny, w, h, relief, low);
  ctx.lineCap = 'round';
  function stroke(path, color, width, alpha) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.globalAlpha = clamp(alpha);
    ctx.stroke(path);
  }
  if (relief) {
    // Light strokes on the night sheet have more apparent weight.
    const ink = p === papers.blue ? relief * .8 : relief;
    stroke(paths.water, p.coast, .65, ink * .43);
    stroke(paths.minor, p.ridge, .61, ink * .36);
    stroke(paths.major, p.ridge, 1.03, ink * .68);
  }
  stroke(paths.coast, p.coast, 1.14, .89);
  ctx.globalAlpha = 1;
}

function engraving(ctx, field, nx, ny, w, h, p, seed) {
  const random = randomStream(seed ^ 0x73e5);
  const gap = Math.max(56, Math.min(128, Math.sqrt(w * h) / 8));
  const sample = (x, y) => field[Math.round(y / h * ny) * (nx + 1) + Math.round(x / w * nx)];
  ctx.strokeStyle = p.ink;
  ctx.fillStyle = p.ink;
  ctx.lineWidth = .66;
  ctx.globalAlpha = .17;
  ctx.beginPath();
  for (let x = gap * .4; x < w; x += gap) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let y = gap * .3; y < h; y += gap) {
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();
  ctx.globalAlpha = .49;
  ctx.beginPath();
  for (let x = gap * .4; x < w; x += gap) {
    for (let y = gap * .3; y < h; y += gap) {
      ctx.moveTo(x - 3, y);
      ctx.lineTo(x + 3, y);
      ctx.moveTo(x, y - 3);
      ctx.lineTo(x, y + 3);
    }
  }
  ctx.stroke();

  // Ripples in the channel, stippled sandbanks and small engraved woodlots.
  ctx.globalAlpha = .4;
  ctx.strokeStyle = p.ridge;
  ctx.beginPath();
  for (let i = 0; i < Math.min(2000, w * h / 680); i++) {
    const x = random() * w, y = random() * h;
    const z = sample(x, y);
    if (z < -.13) {
      ctx.moveTo(x - 1, y);
      ctx.lineTo(x + 2 + random() * 4, y);
      ctx.moveTo(x - 3, y + 2);
      ctx.lineTo(x, y + 2);
    } else if (z < .086) {
      for (let j = 0; j < 5; j++) ctx.fillRect(x + random() * 6, y + random() * 5, .85, .85);
    } else if (z > .32 && z < .48 && random() < .12) {
      for (let j = 0; j < 14; j++) {
        const xx = x + (random() - .5) * 55, yy = y + (random() - .5) * 38;
        if (xx < 0 || xx > w || yy < 0 || yy > h || sample(xx, yy) < .22) continue;
        const size = 2 + random() * 2;
        ctx.moveTo(xx - size * .7, yy);
        ctx.lineTo(xx, yy - size * 1.55);
        ctx.lineTo(xx + size * .7, yy);
        ctx.lineTo(xx - size * .7, yy);
        ctx.moveTo(xx, yy);
        ctx.lineTo(xx, yy + 1.8);
      }
    }
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function paperTooth(ctx, w, h, seed) {
  const random = randomStream(seed);
  const grain = document.createElement('canvas');
  grain.width = 137;
  grain.height = 131;
  const gc = grain.getContext('2d');
  const image = gc.createImageData(grain.width, grain.height);
  for (let i = 0; i < image.data.length; i += 4) {
    const value = random() < .5 ? 0 : 255;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = value;
    image.data[i + 3] = Math.floor(random() * 16);
  }
  gc.putImageData(image, 0, 0);
  ctx.fillStyle = ctx.createPattern(grain, 'repeat');
  ctx.fillRect(0, 0, w, h);
  // Fine fold highlights run across the printed ink rather than the route.
  for (const x of [w * .24, w * .73]) {
    const fold = ctx.createLinearGradient(x - 10, 0, x + 11, 0);
    fold.addColorStop(0, 'rgba(0,0,0,0)');
    fold.addColorStop(.46, 'rgba(0,0,0,.05)');
    fold.addColorStop(.51, 'rgba(255,255,255,.12)');
    fold.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = fold;
    ctx.fillRect(x - 10, 0, 21, h);
  }
}

export function makePlate(w, h, scale, seed, paper, relief, low) {
  const plate = document.createElement('canvas');
  plate.width = Math.max(1, Math.round(w * scale));
  plate.height = Math.max(1, Math.round(h * scale));
  const ctx = plate.getContext('2d', { alpha: false });
  ctx.scale(plate.width / w, plate.height / h);
  const step = Math.max(low ? 5 : 3.35, Math.sqrt(w * h / (low ? 27000 : 78000)));
  const nx = Math.ceil(w / step), ny = Math.ceil(h / step);
  const z = heights(nx, ny, seed);
  hillshade(ctx, z, nx, ny, w, h, paper);
  contours(ctx, z, nx, ny, w, h, paper, relief, low);
  engraving(ctx, z, nx, ny, w, h, paper, seed);
  paperTooth(ctx, w, h, seed);
  return plate;
}
