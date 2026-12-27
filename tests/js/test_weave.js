import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refrainRows, weaveTimeline, wovenRows, weaveIndex, WeaveVisualizer } from '../../web/src/core/visualizers/WeaveVisualizer.js';
import { draftSong, loomGeometry, shuttleAt, songBorder, warpOnTop, yarnEdge } from '../../web/src/core/visualizers/weaveLoom.js';

test('Yarn ends follow a repeatable contour and keep narrow gaps clear',()=>{
  const width=120;
  const mask=new Uint8Array(width*60*4);
  for (let y=16;y<44;y++) for (let x=15;x<105;x++) {
    if (x!==60) mask[(y*width+x)*4+3]=255;
  }
  const strands=yarnEdge(mask,width,5);
  assert.ok(strands.some(s=>s.kind==='fuzz'));
  assert.ok(strands.some(s=>s.kind==='loop'));
  assert.deepEqual(yarnEdge(mask,width,5),strands);
  assert.deepEqual(yarnEdge(mask,width,2),[]);
  for (const {path} of strands) {
    assert.equal(path.length,8);
    assert.ok(path.every(Number.isFinite));
    const [x,y]=path;
    assert.ok(x<19 || x>101 || y<20 || y>40);
  }
});

test('Song border advances with sung words, skips credits and retraces on seek', () => {
  const border = songBorder([{text:'作曲：李',credit:true},{text:'第一句'},{text:''},{text:'最后一句'}],1000,14);
  assert.equal(border.extent(-1,1),0);
  assert.equal(border.extent(0,1),0);
  const middle = border.extent(1,.5);
  assert.ok(middle>0 && middle<border.extent(1,1));
  assert.equal(border.extent(1,1),border.extent(3,0));
  assert.equal(border.extent(3,1),1000);
  assert.equal(border.extent(1,.5),middle);
  assert.equal(songBorder([],420,8).extent(0,1),0);
});
import { chartForLine, weaveChart, drawScene } from '../../web/src/core/visualizers/weaveScene.js';
import { creditParts, rollWindow, stitchHandoff, drawLoops } from '../../web/src/core/visualizers/weaveTransition.js';
import { APPEARANCE_MODE_MAP, collectSchemaModeVars } from '../../web/src/config/appearanceSchema.js';
import { MODE_FIELDS_BY_MODE } from '../../web/src/core/vfxRecipe.js';

test('Credits separate the role from the names without splitting dialogue', () => {
  assert.deepEqual(creditParts('推广策划： 刘维刚、陈蓓'), {role:'推广策划', names:'刘维刚、陈蓓'});
  assert.equal(creditParts('Composer: Jane').names,'Jane');
  assert.equal(creditParts('你说：我们走吧'),null);
  assert.equal(creditParts('我想你'),null);
});

test('Stitches never double expose old and new text at the same position', () => {
  for (const x of [0,.25,.5,.75,1]) {
    assert.equal(stitchHandoff(0,x,false),1);
    assert.equal(stitchHandoff(1,x,true),1);
    for (let i=0;i<=100;i++) {
      const t = i/100;
      assert.equal(stitchHandoff(t,x,true)*stitchHandoff(t,x,false),0);
    }
  }
});

test('Handoff anticipates the next syllable and is continuous across a seek', () => {
  const lines = [0,4000,8000].map(start=>({start}));
  const before = rollWindow(lines,0,3900,1);
  const after = rollWindow(lines,1,4100,1);
  assert.equal(before.incoming,1);
  assert.ok(before.phase < after.phase);
  assert.deepEqual(rollWindow(lines,0,4000,1),rollWindow(lines,1,4000,1));
  assert.equal(rollWindow(lines,1,4000,0),null);
  assert.equal(rollWindow(lines,1,4400,1),null);
  assert.equal(rollWindow([{start:0},{start:300}],1,300,1),null);
});

test('The closing edge travels from the last letter back to the first with no empty frame', () => {
  const lines = [{start:0},{start:4000},{start:8000}];
  const change = rollWindow(lines,1,4000,1);
  assert.ok(stitchHandoff(change.phase,.1,true)>.7);
  assert.equal(stitchHandoff(.4,.1,false),1);
  assert.equal(stitchHandoff(.4,.95,true),1);
  for (let n=0;n<=100;n++) {
    const t = n/100;
    assert.ok(stitchHandoff(t,.25,false)+stitchHandoff(t,.75,true)>=1);
  }
});

test('Refrains preserve lyric text and break at a readable boundary', () => {
  const text = '风把月光织成了海';
  assert.deepEqual(refrainRows(text,'verse'),[text]);
  assert.deepEqual(refrainRows(text,'chorus'),['风把月光','织成了海']);
  for (const phrase of ['春天开满了花','落日，你好','My only home', '星のひかり']) {
    const rows = refrainRows(phrase,'chorus');
    assert.equal(rows.length,2);
    assert.equal(rows.join(''),phrase);
    assert.ok(rows.every(row=>row.trim() && !/^[，。！？]/.test(row)));
  }
});

test('Single words, long verses and joining scripts stay together', () => {
  for (const phrase of ['月光','Unbroken','صوت من بعيد','我想把窗边的灯火和整条街的星光都带回去']) {
    assert.deepEqual(refrainRows(phrase,'chorus'),[phrase]);
  }
});

test('Weave follows shaped widths, holds between words and supports backward seeking', () => {
  const line = { start: 100, words: [
    { text: 'i', start: 150, end: 250 },
    { word: '海', startTime: 600, duration: 300 },
  ] };
  const timeline = weaveTimeline(line, 'i 海', s => s.length === 1 ? 4 : 20, Infinity);
  assert.equal(timeline.position(0), 0);
  assert.equal(timeline.position(200), 2);
  assert.equal(timeline.position(450), 4);
  assert.equal(timeline.position(750), 12);
  assert.equal(timeline.position(950), 20);
  assert.equal(timeline.position(150), 0);
  assert.equal(timeline.end, 900);
});

test('Weave falls back to the visible line interval for LRC and unmatched tokens', () => {
  for (const words of [[], [{ text: 'X', start: 0, end: 500 }]]) {
    const t = weaveTimeline({ time: 1000, words }, '光', () => 36, 3000);
    assert.equal(t.position(500), 0);
    assert.equal(t.position(2000), 18);
    assert.equal(t.position(3100), 36);
  }
});

test('Weave workshop controls are supported in visual recipes', () => {
  assert.equal(APPEARANCE_MODE_MAP.weave.family, 'editorial');
  const fields = [...collectSchemaModeVars('weave')];
  assert.ok(fields.includes('weaveMaterial'));
  assert.ok(fields.includes('weaveMotion'));
  assert.ok(fields.includes('weaveWidth'));
  assert.ok(fields.includes('weaveScene'));
  for (const key of fields) assert.ok(MODE_FIELDS_BY_MODE.weave.includes(key), key);
});

test('Lyric charts follow imagery, with a repeatable pattern for returning refrains', () => {
  const sea = chartForLine('风把月光织成了海', 'chorus');
  assert.equal(sea.subject, 'sea');
  assert.equal(sea.moon, true);
  assert.deepEqual(chartForLine('风把月光，织成了海！', 'chorus'), sea);
  assert.equal(chartForLine('Snow on the mountain').subject, 'alpine');
  assert.equal(chartForLine('灯亮了').subject, 'village');
  assert.equal(chartForLine('星光').subject, 'night');
  assert.equal(chartForLine('春光').subject, 'garden');
  assert.equal(chartForLine('走吧', 'chorus').motif, 'diamonds');
  assert.equal(chartForLine('走吧', 'verse').subject, 'pattern');
  assert.equal(chartForLine('我还是会想你', 'verse').motif, 'longing');
  assert.equal(chartForLine('我终于忘了你', 'chorus').motif, 'broken');
  assert.equal(chartForLine('一个人的时候', 'bridge').motif, 'alone');
});

test('Shuttle alternates and the cloth advances only after the pass is complete', () => {
  assert.equal(shuttleAt(0).head, 0);
  assert.equal(shuttleAt(.42).head, .5);
  assert.equal(shuttleAt(.75).feed, 0);
  assert.equal(shuttleAt(.9).head, 1);
  assert.ok(shuttleAt(.9).feed > 0);
  assert.equal(shuttleAt(1).head, 1);
  assert.ok(shuttleAt(1.7).head < .2);
  assert.equal(shuttleAt(2).head, 0);
});

test('Draft time is continuous across changes of density, reversible and works without lyrics', () => {
  const draft = draftSong([{start:0},{start:3000}], {getLine:i=>({energy:i})});
  const pos = draft.at(1600);
  assert.ok(draft.at(3001)-draft.at(3000) > draft.at(3000)-draft.at(2999));
  assert.ok(draft.at(3001)-draft.at(2999) < .01);
  assert.equal(draft.at(1600),pos);
  assert.equal(draftSong([]).at(820),1);
});

test('Ribbon thickness scales with the viewport and preserves space for the lyrics', () => {
  for (const [w,h] of [[420,780],[1120,680],[1920,1080]]) {
    const slim = loomGeometry(w,h,1,.65);
    const thick = loomGeometry(w,h,1,1.6);
    assert.ok(thick.unit > slim.unit);
    assert.ok(thick.bottom - thick.top >= h*.28);
    assert.ok(thick.rail > thick.bottom + 3*thick.unit && thick.rail < h);
  }
});

test('The loom repeats a mirrored draft and interlaces each warp', () => {
  for (let x=-16;x<=16;x++) {
    const column = new Set();
    for (let y=0;y<16;y++) {
      const over = warpOnTop(x,y);
      assert.equal(over,warpOnTop(x+16,y));
      assert.equal(over,warpOnTop(-x,y));
      column.add(over);
    }
    assert.equal(column.size,2);
  }
});

test('Start-only and overlapping LRC phrases stay on their new line after the seam', () => {
  const lines = [{start:0},{start:2250,end:6200},{time:4400}];
  const expected = [-1,0,0,1,1,1,2,2,2,1,0];
  const times = [-1,0,2130,2250,2450,3200,4400,4560,5100,4320,320];
  assert.deepEqual(times.map(t=>weaveIndex(lines,t)),expected);
  assert.equal(weaveIndex([],0),-1);
  assert.equal(weaveIndex([{time:800}],500),-1);
  const v = new WeaveVisualizer(null);
  v.lines = lines;
  const actual = [];
  v.onUpdate = (_ms,_seconds,index) => actual.push(index);
  times.forEach(t=>v.update(t/1000));
  assert.deepEqual(actual,expected);
  assert.equal(v.activeLineIndex,0);
});

test('A held final word is not pulled out early during a close handoff', () => {
  for (const word of [{end:3930},{endTime:3990},{startTime:3810,duration:180}]) {
    const lines = [{start:0,words:[word]},{start:4000},{start:6200}];
    assert.equal(rollWindow(lines,0,3800,1),null);
    const change = rollWindow(lines,1,4000,1);
    assert.ok(change.span<=250);
    assert.equal(change.incoming,1);
    assert.deepEqual(change,rollWindow(lines,0,4000,1));
  }
});

test('Portrait wraps preserve original text, word boundaries, punctuation and combining marks', () => {
  const measure = s=>[...s].reduce((n,c)=>n+(/\p{Script=Han}/u.test(c) ? 2 : 1),0);
  for (const [text,n] of [
    ['我想把窗边的灯火和整条街的星光都带回去',2],
    ['指尖的花，窗下的雨。这样把时间写下来',3],
    ['静かな朝、窓辺には花の香りが漂っている。',3],
    ['The moment you let go and all the streets begin to sing again',3],
    ['Moss and  light   on a rainy street',2],
    ['صوت جميل يأتي من بعيد',2],
    ['Amélie 与夜色👩‍🎨一起 / 東京の朝',3],
  ]) {
    const rows = wovenRows(text,n,measure);
    assert.equal(rows.length,n);
    assert.equal(rows.join(''),text);
    assert.ok(rows.every(row=>row.trim() && !/^[\p{Mark}，。、：！？」]/u.test(row)));
    for (const row of rows.slice(0,-1)) assert.doesNotMatch(row,/[a-z\u0600-\u06ff]$/i);
  }
  assert.deepEqual(wovenRows('مرحبا',3,measure),['مرحبا']);
  assert.deepEqual(wovenRows('Unbroken',3,measure),['Unbroken']);
  assert.deepEqual(wovenRows('',3,measure),['']);
});

test('Every chart is deterministic, visibly distinct and clear of the live transport', () => {
  for (const [width,height,bar] of [[440,825,717],[1280,760,649],[1920,1080,952],[280,166,136]]) {
    const geometry = loomGeometry(width,height,1,1,bar);
    assert.ok(geometry.hem<bar && geometry.hem>height*.58);
    const seen = new Set();
    for (const line of ['海面','雪山','花园','街灯','夜色','重逢']) {
      const info = chartForLine(line,'verse');
      const data = weaveChart(width,height,info);
      assert.deepEqual(data,weaveChart(width,height,info));
      assert.equal(data.grid.length,data.rows*data.cols);
      assert.ok(data.grid.every(x=>x<12));
      assert.ok(data.sparks.every(([x,y])=>x>=0 && y>=0 && x<data.cols && y<data.rows));
      assert.ok(data.grid.some(c=>c) && data.grid.some(c=>!c));
      seen.add(data.grid.join(''));
    }
    assert.equal(seen.size,6);
  }
});

test('Dye bands tessellate without holes or extra full-frame canvases in both directions', () => {
  const canvas = {width:443};
  for (const rtl of [false,true]) {
    for (const progress of [0,.013,.48,.5,.987,1]) {
      const bands = [];
      const ctx = {globalAlpha:1,save(){},restore(){},drawImage(tile,left,y,w,h,x){
        assert.equal(tile,canvas);
        assert.equal(x,left);
        bands.push([x,w,this.globalAlpha]);
      }};
      drawScene(ctx,{canvas,height:180,pitch:4,sparks:[]},180,progress,rtl,300,1,.6);
      assert.ok(bands.length<=8);
      let last=0;
      for (const [x,w,alpha] of bands.sort((a,b)=>a[0]-b[0])) {
        assert.equal(x,last);
        assert.ok(w>0);
        assert.ok(alpha>=.6 && alpha<=1);
        last+=w;
      }
      assert.equal(last,canvas.width);
      if (progress===1) assert.equal(bands[0][2],1);
    }
  }
});

test('Joining two single characters sweeps through their ink, not the whole screen', () => {
  for (const rtl of [false,true]) {
    const layer = {width:120,height:130};
    for (let i=0;i<=100;i++) {
      const change = {phase:i/100,letterWidth:140,letterLeft:570};
      let coverage=0;
      for (const incoming of [false,true]) {
        const ctx = {canvas:{width:1280},globalAlpha:1,drawImage(_tile,_x,_y,width){
          coverage+=width*this.globalAlpha;
        }};
        drawLoops(ctx,layer,580,200,change,incoming,rtl,100);
        assert.equal(ctx.globalAlpha,1);
      }
      assert.ok(coverage>layer.width*.5 && coverage<=layer.width+.001);
    }
  }
});
