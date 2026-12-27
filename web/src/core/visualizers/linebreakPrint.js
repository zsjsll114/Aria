import { linebreakClamp, linebreakEase } from './linebreakTimeline.js';
import { setLinebreakType } from './linebreakType.js';
import { linebreakInk, paintLinebreakScene } from './linebreakScene.js';
import { adaptEmotionColorForSurface } from './wordColoring.js';

export function linebreakWordInk(word, ms, reduced) {
  if (ms < word.start) return 0;
  if (reduced || ms >= word.end) return 1;
  return linebreakClamp((ms - word.start) / (word.end - word.start));
}

function renderRows(ctx, layout, ms, reduced) {
  const palette = linebreakInk(layout.scene.shot);

  for (const row of layout.all) {
    setLinebreakType(ctx, row.style);
    const muted = row.band === 'memory' || row.band === 'echo';
    const gloss = row.band === 'gloss';
    ctx.fillStyle = gloss ? palette.quiet : muted ? palette.memory :
      row.band === 'lower' ? palette.cobalt : palette.navy;
    ctx.fillText(row.text, row.x, row.y);
    if (muted || gloss) continue;
    const paperHex = palette.paper || '#142236';
    const emotions = Array.isArray(row.emotions) ? row.emotions : [];
    const rtl = row.dir === 'rtl';
    if (emotions.length) {
      for (const em of emotions) {
        const emColor = adaptEmotionColorForSurface(em.color, { paperHex, minContrast: 4.5 });
        let step = 1;
        if (row.ink.length && em.start !== null && em.end !== null) {
          step = linebreakWordInk(em, ms, reduced);
          if (step <= 0) continue;
        }
        const edge = rtl ? em.x1 - (em.x1 - em.x0) * step : em.x0 + (em.x1 - em.x0) * step;
        const from = step >= 1 || !rtl ? em.x0 : edge;
        const to = step >= 1 || rtl ? em.x1 : edge;
        ctx.save();
        ctx.beginPath();
        ctx.rect(from - .35, row.y - row.ascent - 2, to - from + .7, row.ascent + row.descent + 4);
        ctx.clip();
        ctx.fillStyle = emColor;
        ctx.fillText(row.text, row.x, row.y);
        ctx.restore();
      }
    }
    const tone = palette.coral;
    for (const word of row.ink) {
      const step = linebreakWordInk(word, ms, reduced);
      if (!step || (!reduced && ms >= word.end + 250)) continue;
      const hitEmo = emotions.find(em => em.x0 < word.x1 - .5 && word.x0 < em.x1 - .5);
      const activeTone = hitEmo
        ? adaptEmotionColorForSurface(hitEmo.color, { paperHex, minContrast: 4.5 })
        : tone;
      const edge = rtl ? word.x1 - (word.x1 - word.x0) * step : word.x0 + (word.x1 - word.x0) * step;
      const feather = linebreakClamp(row.style.size * .076, 2, 12);
      const from = step >= 1 || !rtl ? word.x0 : Math.max(word.x0, edge - feather);
      const to = step >= 1 || rtl ? word.x1 : Math.min(word.x1, edge + feather);
      ctx.save();
      if (step >= 1) {
        ctx.globalAlpha = reduced ? .25 : 1 - linebreakEase((ms - word.end) / 250);
      }
      ctx.beginPath();
      ctx.rect(from - .35, row.y - row.ascent - 2, to - from + .7, row.ascent + row.descent + 4);
      ctx.clip();
      if (step >= 1) ctx.fillStyle = activeTone;
      else {
        const ink = ctx.createLinearGradient(edge - feather, 0, edge + feather, 0);
        ink.addColorStop(0, rtl ? activeTone + '00' : activeTone);
        ink.addColorStop(1, rtl ? activeTone : activeTone + '00');
        ctx.fillStyle = ink;
      }
      ctx.fillText(row.text, row.x, row.y);
      ctx.restore();
    }
  }
}

export function paintLinebreak(ctx, paper, scene, layout, frame) {
  paintLinebreakScene(ctx, paper, scene, frame);
  if (!layout || layout.overflow) return;
  const entry = 1 - linebreakEase(frame.age / 220);
  const last = layout.all.at(-1);
  const room = scene.bottom - last.y - last.descent;
  ctx.save();
  ctx.translate(0, Math.round(entry * linebreakClamp(room, 0, Math.min(8, scene.height * .012))));
  renderRows(ctx, layout, frame.ms, frame.reduced);
  ctx.restore();
}

export function inkSnapshotKey(layout, ms, reduced, low) {
  if (!layout || layout.overflow) return '';
  return layout.rows.flatMap(row => row.ink.map(word => {
    const ink = linebreakWordInk(word, ms, reduced);
    if (ink <= 0) return '-';
    if (ink >= 1) return '+' + (reduced ? 6 : Math.floor(linebreakEase((ms - word.end) / 250) * 6));
    return Math.floor(ink * (low ? 28 : 49));
  })).join('/');
}
