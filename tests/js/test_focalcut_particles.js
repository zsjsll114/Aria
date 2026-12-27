import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFocalCutStoryboard, evaluateFocalCutCamera } from '../../web/src/core/visualizers/focalcut/focalcutWorld.js';
import { buildCueVisualPlan, packFrameShapesToBuffer, MAX_SHAPES, SHAPE_STRIDE } from '../../web/src/core/visualizers/focalcut/focalcutDiagrams.js';
import { compileLyricInk, writeLyricInk, LYRIC_INK_DROP } from '../../web/src/core/visualizers/focalcut/focalcutParticles.js';

const colour = [.75,.24,.16];
const lyric = (lineIndex, text, start = lineIndex * 4200, end = start + 4200) => {
  const characters = Array.from(text);
  const step = (end-start) / characters.length;
  return {
    lineIndex, text, start, end,
    units: characters.map((ch, i) => ({text:ch, start:start+i*step, end:start+(i+1)*step,
      isEmotion:i===2, isSpace:ch===' '})),
  };
};

function sheet(role = 'verse') {
  return compileFocalCutStoryboard([
    lyric(0, '遠山藏着一卷未寫完的信'),
    lyric(1, '月色落在窗外'),
  ], {getLine:() => ({sectionRole:role})}, 24)[0];
}

function print(cue, time, width = 1300, height = 800, overrides = {}) {
  const inset = width < 600 ? .18 : .065;
  const camera = evaluateFocalCutCamera(cue, time, width / height, 0, 1, {}, {
    width, height, side:inset, top:.14, bottom:.22,
  });
  const rows = [];
  writeLyricInk((...i) => rows.push(i), compileLyricInk(cue), time, .4, colour, {
    camera, width, height, sideInset:inset, ...overrides,
  });
  return rows;
}

test('Ink droplets live outside the lyric and animate like ink, not paper glitter', () => {
  const cue = sheet();
  const plan = compileLyricInk(cue);
  assert.equal(plan.drift.length,6);
  assert.ok(plan.traces.length >= 1 && plan.traces.length <= 2);
  const a = print(cue,1.75);
  const b = print(cue,2.08);
  assert.notDeepEqual(a,b);
  assert.deepEqual(a,print(cue,1.75));
  assert.ok(a.length >= 4 && a.length <= 34);
  const ink = a.filter(p => p[5] === LYRIC_INK_DROP);
  assert.ok(ink.some(p => p[8] > .8) && ink.some(p => p[10] > .8));
  const bounds=cue.layout.bounds;
  for (const p of [...a,...b]) {
    assert.ok(p[1] > bounds.maxY || p[1] < bounds.minY ||
      p[0] > bounds.maxX || p[0] < bounds.minX, 'Ink landed on a letter');
    assert.ok(p.every(Number.isFinite), 'Invalid geometry in air');
  }
  assert.deepEqual(print(cue,cue.visibleEnd+.12),[]);
});

test('Clean, illustrated and enlarged shots use the same ink plan', () => {
  const cue = sheet('chorus');
  const ink = compileLyricInk(cue);
  assert.deepEqual(buildCueVisualPlan(cue,colour,true,true).lyricInk,ink);
  assert.deepEqual(buildCueVisualPlan(cue,colour,true,false).lyricInk,ink);
  const time = ink.traces[0].start + .32;
  const camera = evaluateFocalCutCamera(cue,time,1.7,0,1,{},{width:1300});
  const plan = buildCueVisualPlan(cue,colour,true,true);
  const buffer = new Float32Array(MAX_SHAPES * SHAPE_STRIDE);
  const frozen = packFrameShapesToBuffer(buffer,plan,cue,time,0,colour);
  const animated = packFrameShapesToBuffer(buffer,plan,cue,time,0,colour, {
    camera, width:1300, height:780, sideInset:.058,
  });
  assert.ok(animated > frozen);
  assert.ok(animated - frozen < 35);
});

test('Split apertures and narrow captions receive no oversized droplets', () => {
  const cue = sheet('chorus');
  for (const [w,h] of [[412,844], [840,484], [1300,780]]) {
    for (let t=.2;t<4;t+=.19) {
      const orbit = print(cue,t,w,h);
      assert.ok(orbit.length <= 35);
      if (w<640) assert.ok(orbit.length <= 14);
    }
  }
  const options = {camera:{
    x:0,y:3.3,viewH:2.2,roll:0,mask:2,height:.63,center:.58,split:{ratio:.61},
  }};
  const clear = print(cue,1.6,1300,800,options);
  assert.deepEqual(clear,[]);
});

test('A quiet bridge is breathing ink, and a staccato run never bursts between short lines', () => {
  const plan = compileLyricInk(sheet('bridge'));
  assert.equal(plan.traces.length,0);
  assert.equal(plan.drift.length,3);
  const short = ['我','你','他'].map((ch,i) => lyric(i,ch,200*i,200*(i+1)));
  const cues = compileFocalCutStoryboard(short,null,7).slice(0,3);
  const first = compileLyricInk(cues[0]);
  assert.ok(cues[0].spread?.staccato);
  assert.equal(first.traces.length,0);
  assert.equal(first.drift.length,2);
  for (const cue of cues) {
    assert.deepEqual(compileLyricInk(cue),first);
    const t=.32, w=1120,h=660;
    const actual = print(cue,t,w,h);
    assert.deepEqual(actual,print(cues[0],t,w,h));
    assert.ok(actual.length <= 2);
  }
});
