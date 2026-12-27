import { test } from 'node:test';
import { FocalCutVisualizer } from '../../web/src/core/visualizers/FocalCutVisualizer.js';
import { GLYPH_STRIDE } from '../../web/src/core/visualizers/focalcut/focalcutWebGL.js';
import { samplePlateStrikes } from '../../web/src/core/visualizers/focalcut/focalcutPrint.js';
import assert from 'node:assert/strict';
import { FocalCutGlyphAtlas, compileFocalCutStoryboard, evaluateFocalCutCamera, layoutCueInWorld } from '../../web/src/core/visualizers/focalcut/focalcutWorld.js';
import { buildCueVisualPlan, packFrameShapesToBuffer } from '../../web/src/core/visualizers/focalcut/focalcutDiagrams.js';

function line(index,words) {
  const start=index*4000;
  const step=4000/words.length;
  return {lineIndex:index,text:words.join(''),start,end:start+4000,
    units:words.map((text,i)=>({text,start:start+i*step,end:start+(i+1)*step}))};
}

const lyrics=['我在等风来','风来时你已走远','远山也曾等过你','晴空下的回声']
  .map((s,i)=>line(i,Array.from(s)));
const dir={getLine:i=>({sectionRole:i>=2 ? 'chorus' : 'verse'})};
const compile=rate=>compileFocalCutStoryboard(lyrics,dir,103,rate).filter(c=>c.lineIndex>=0);
const camera=(cue,t,options={},aspect=1.7)=>evaluateFocalCutCamera(cue,t,aspect,0,.9,options);

test('FocalCut cut rate changes actual shot boundaries and respects the handoff',()=>{
  const counts=['calm','normal','intense'].map(rate=>{
    const cues=compile(rate);
    for (const [i,c] of cues.entries()) {
      if (i>0) assert.equal(cues[i-1].visibleEnd,c.visibleStart);
      assert.ok(c.shots.every(s=>s.end-s.start>=.48));
    }
    return cues.reduce((n,c)=>n+c.shots.length,0);
  });
  assert.ok(counts[0]<counts[1] && counts[1]<counts[2]);
});

test('A spread shares both lines, ink and camera position across a seek',()=>{
  const [a,b,c,d]=compile('normal');
  assert.equal(a.edition,'spread');
  assert.equal(a.layout.glyphs,b.layout.glyphs);
  assert.equal(a.layout.glyphs.map(g=>g.ch).join(''),a.text+b.text);
  const start=camera(a,b.visibleStart),end=camera(b,b.visibleStart);
  for (const key of ['x','y','roll','viewH','halftoneAngle']) assert.equal(start[key],end[key]);
  assert.equal(start.invert,true);
  assert.equal(camera(c,c.visibleStart).invert,false);
  assert.equal(camera(c,c.visibleStart).flood,1);
  assert.equal(camera(c,c.startSec+.5).flood,0);
  assert.equal(camera(d,d.visibleStart).flood,0);
  const plan=guides=>buildCueVisualPlan(a,[1,0,0],guides).staticShapes.length;
  assert.ok(plan(true)>plan(false));
});

test('A long couplet cuts on a sung word and keeps that setup through its turn',()=>{
  const [a,b] = compile('normal');
  const [opening, pickup] = a.shots;
  assert.equal(opening.kind,'far');
  assert.equal(pickup.start,a.layout.words[pickup.wordIdx].start);
  assert.equal(opening.end,pickup.start);
  assert.equal(pickup.kind,b.shots[0].kind);
  assert.ok(camera(a,pickup.start-.001).viewH > camera(a,pickup.start).viewH * 1.18);
  assert.equal(compile('calm')[0].shots.length,1);
  const narrow = t => evaluateFocalCutCamera(a,t,.48,0,1,{}, {width:414});
  assert.equal(narrow(pickup.start-.001).viewH,narrow(pickup.start).viewH);
});

test('Rain and pulse plates use actual attacks across a turn, and rewind without a stale ripple',()=>{
  const lines=['听雨落在玻璃上','滴答之间','你听见我的心跳'].map((text,i)=>line(i,[...text]));
  const [a,b,c] = compileFocalCutStoryboard(lines,dir,103);
  assert.equal(a.print,b.print);
  assert.equal(a.print.kind,9);
  assert.equal(c.print.kind,10);
  assert.ok(a.print.strikes.includes(b.startSec));
  const ages = new Float32Array(3);
  const sample = t => {
    samplePlateStrikes(a.print.strikes,t,ages);
    return Array.from(ages);
  };
  const first = sample(4.25);
  assert.equal(first[0],.25);
  assert.equal(first[2],.75);
  assert.equal(sample(5)[0],0);
  assert.deepEqual(sample(4.25),first);
  assert.deepEqual(sample(-.125),[2,2,.125]);
  assert.equal(compileFocalCutStoryboard([line(0,['the','brain','is','singular'])],null)[0].studyKind,undefined);
});

test('Animated margin clusters leave the type clear throughout their full orbit',()=>{
  for(const cue of compile('normal')) {
    const b=cue.layout.bounds;
    for (const clean of [false,true]) {
      const {ambientBlobs,collisions}=buildCueVisualPlan(cue,[1,0,0],true,clean);
      for(const drop of ambientBlobs) {
        const gap=Math.max(drop.bx-b.maxX,b.minX-drop.bx) - Math.abs(drop.driftX);
        assert.ok(gap > drop.radius*.82);
      }
      for(const hit of collisions) {
        assert.ok(cue.layout.glyphs.some(g=>g.start===hit.hitTime));
        const gap=Math.max(hit.hy-b.maxY,b.minY-hit.hy);
        assert.ok(hit.frags.every(f=>f.range*hit.squash + f.size < gap));
      }
    }
  }
});

test('Macro uses the sung Han character, honors the split switch and fits a narrow display',()=>{
  const c=compile('normal')[2];
  const t=c.shots[1].start+.63;
  const {split}=camera(c,t);
  assert.equal(split.count,1);
  const active=c.layout.glyphs.find(g=>g.start<=t && t<g.end);
  assert.equal(c.layout.glyphs[split.first],active);
  assert.equal(camera(c,t,{focalcutSplitLens:false}).split,null);
  const narrow=camera(c,t,{},.55);
  assert.equal(narrow.split,null);
  assert.ok(narrow.viewH*.55>=c.layout.bounds.w);
});

test('English closeups preserve the whole word and repeated timestamps do not leave holes',()=>{
  const songLine=line(2,['stay',' ','a',' ','lit','tle',' ','longer']);
  for (const unit of songLine.units) unit.isSpace=unit.text===' ';
  const cue=compileFocalCutStoryboard([songLine,line(2,['duplicate'])],dir,103)
    .find(c=>c.lineIndex===2);
  assert.ok(cue.visibleEnd>cue.startSec);
  const split=camera(cue,10.2).split;
  assert.equal(cue.layout.glyphs.slice(split.first,split.first+split.count).map(g=>g.ch).join(''),'little');
});

test('Prints span the whole spread and yield the margin to a closeup',()=>{
  const [a,b,c,d]=compile('normal');
  assert.equal(a.print,b.print);
  assert.equal(a.print.start,a.visibleStart);
  assert.equal(a.print.end,b.visibleEnd);
  assert.deepEqual([a,c,d].map(cue=>cue.print.kind),[1,2,3]);
  const t=c.shots[1].start+.1;
  assert.equal(camera(c,t).print,null);
  assert.equal(camera(c,t,{focalcutSplitLens:false}).print,c.print);
  assert.equal(camera(c,c.startSec).print,c.print);
  assert.equal(d.shots.some(shot=>shot.kind==='macro'),false);
});

test('Abstract lyrics alternate graphic motifs and type-only pages',()=>{
  const lines=Array.from({length:9},(_,i)=>line(i,Array.from('我依然记得你')));
  const pages=compileFocalCutStoryboard(lines,null,103)
    .filter(c=>c.lineIndex>=0 && (!c.spread || c.spread.number===c.cueIndex));
  const kinds=pages.map(c=>c.print?.kind);
  assert.ok(kinds.includes(undefined));
  assert.ok(kinds.includes(3) && kinds.includes(5));
  assert.ok(kinds.every(k=>!k || k===3 || k===5));
});

test('Ink accents never interrupt a planned shot, invert the page or drop the print',()=>{
  for (const rate of ['calm','normal','intense']) {
    const cues=compile(rate);
    for (const cue of cues) {
      for (const shot of cue.shots) {
        const opening=camera(cue,shot.start,{focalcutCutRate:rate});
        for (let t=shot.start;t<shot.end;t+=1/60) {
          const frame=camera(cue,t,{focalcutCutRate:rate});
          assert.equal(frame.shot,shot);
          assert.equal(frame.invert,opening.invert);
          assert.equal(frame.print,opening.print);
          assert.equal(Boolean(frame.split),Boolean(opening.split));
        }
      }
    }
  }
});

test('The macro panel follows syllables without closing when a single emotional glyph ends',()=>{
  const ln=line(0,Array.from('等天边的光亮起'));
  ln.units[0].isEmotion=true;
  const cue=compileFocalCutStoryboard([ln],dir,103)[0];
  assert.equal(cue.shots[0].kind,'macro');
  assert.equal(camera(cue,.1).split.first,0);
  const next=camera(cue,.8);
  assert.equal(next.shot,cue.shots[0]);
  assert.equal(next.split.first,1);
  assert.equal(camera(cue,.8,{focalcutSplitLens:false}).split,null);
  assert.equal(camera(cue,.8,{},.7).split,null);
});

test('Accents retain their syllable times and spacing, even on the second page of a spread',()=>{
  const collect=cues=>cues.flatMap(cue=>{
    const offset=cue.layout.glyphOffset || 0;
    const count=cue.layout.words.reduce((n,w)=>n+w.glyphs.length,0);
    const hits=new Map();
    for (const g of cue.layout.glyphs.slice(offset,offset+count)) {
      if (g.accentAt==null) continue;
      assert.ok(g.accentAt>=cue.startSec && g.accentAt<cue.visibleEnd);
      const group=hits.get(g.accentAt) || [];
      group.push(g);
      hits.set(g.accentAt,group);
    }
    return [...hits.values()];
  });
  assert.equal(collect(compile('calm')).length,0);
  const normal=compile('normal');
  assert.ok(collect([normal[0]]).length>0);
  assert.ok(collect([normal[1]]).length>0);
  const fast=collect(compile('intense'));
  assert.ok(fast.length>0);
  for (const [i,group] of fast.entries()) {
    assert.equal(group[0].accentAt,group.at(-1).start);
    if (i) assert.ok(group[0].accentAt-fast[i-1][0].accentAt>=1.25);
    assert.doesNotMatch(group.map(g=>g.ch).join(''),/^[的也在]$/u);
  }
});

test('Ink remains on the original page until handoff, including after backward seek',()=>{
  const cue=compile('normal')[1];
  const glyphs=cue.layout.glyphs;
  const index=glyphs.findIndex(g=>g.accentAt>=cue.startSec);
  assert.ok(index>=0);
  const at=glyphs[index].accentAt;
  const buffer=new Float32Array(glyphs.length*GLYPH_STRIDE);
  const renderer={getGlyphBuffer:()=>buffer};
  const atlas={getGlyph:()=>({cellToEm:1,u0:0,v0:0,u1:1,v1:1})};
  const visualizer={renderer,atlas,_palette:{accent01:[.8,.2,.15]}};
  function pack(time,enabled=true) {
    const n=FocalCutVisualizer.prototype._packCueGlyphs.call(visualizer,cue,{notes:[]},time,enabled);
    assert.equal(n,glyphs.length);
    return glyphs.map((_,i)=>buffer[i*GLYPH_STRIDE+10]);
  }
  const before=pack(at-.01);
  const atHit=pack(at);
  assert.equal(before[index],0);
  assert.equal(atHit[index],1);
  assert.equal(pack(at+.4)[index],1);
  assert.equal(pack(at,false)[index],0);
  assert.deepEqual(pack(at-.01),before);
  assert.deepEqual(pack(at),atHit);
});

const phrases=(length,role,rate='normal',seed=721)=>{
  const lines=Array.from({length},(_,i)=>line(i,Array.from('我依然记得你')));
  const direction={getLine:()=>({sectionRole:role})};
  return compileFocalCutStoryboard(lines,direction,seed,rate).filter(c=>c.lineIndex>=0);
};

test('Homogeneous lyrics get a seeded vocabulary, not eight identical opening wides',()=>{
  const opening=cues=>cues.map(c=>c.shots[0].kind);
  const verse=phrases(36,'verse');
  const chorus=phrases(36,'chorus');
  assert.deepEqual(opening(verse),opening(phrases(36,'verse')));
  assert.notDeepEqual(opening(verse),opening(phrases(36,'verse','normal',732)));
  assert.ok(new Set(opening(verse).slice(0,8)).size>=4);
  assert.ok(new Set(verse.map(c=>c.layout.composition)).size>=7);
  const kinds=new Set(chorus.flatMap(c=>c.shots.map(s=>s.kind)));
  for (const kind of ['iris','rail','fan','track','crane','pushin','pullback','close','dutch','macro','wide']) {
    assert.ok(kinds.has(kind),kind+' missing');
  }
  const inserts=chorus.flatMap(c=>c.shots.filter(s=>s.kind==='macro'));
  assert.equal(new Set(inserts.map(s=>s.loupe)).size,3);
  assert.ok(inserts.every((s,i)=>!i || s.side===-inserts[i-1].side));
});

test('No A-B-A edits or returning plates in a phrase, with or without the secondary lens',()=>{
  for (const rate of ['calm','normal','intense']) for (const role of ['verse','chorus']) {
    const cues=phrases(24,role,rate);
    // Both halves of one spread are a single physical shot.
    const takes=cues.filter(c=>!c.spread || c.spread.number===c.cueIndex)
      .flatMap(c=>c.shots.map(s=>s.kind));
    for (let i=1;i<takes.length;i++) {
      assert.notEqual(takes[i],takes[i-1]);
      assert.notEqual(takes[i],takes[i-2]);
    }
    for (const cue of cues) for (const enabled of [true,false]) {
      let lost=false;
      for (const shot of cue.shots) {
        const cam=camera(cue,shot.start,{focalcutCutRate:rate,focalcutSplitLens:enabled});
        if (!cam.print) lost=true;
        else assert.ok(!lost,'artwork popped back on the same sheet');
        if (rate==='calm' || !enabled) assert.equal(cam.split,null);
      }
    }
  }
});

test('Transient energy inside a verse does not flash the negative or trigger a chapter wipe',()=>{
  const rows=['轻声说','啊','再说一遍'].map((text,i)=>line(i,Array.from(text)));
  const cues=compileFocalCutStoryboard(rows,{getLine:i=>({sectionRole:'verse',intensity:i === 1 ? .93 : .25})});
  for (const cue of cues.slice(0,3)) {
    const shot=camera(cue,cue.visibleStart);
    assert.ok(shot.invert);
    assert.equal(shot.flood,0);
  }
});

test('A one-beat annotation cannot flash a different chapter and return',()=>{
  const rows=['别停下','啊','一起唱'].map((text,i)=>line(i,Array.from(text)));
  rows[1].end=4550;
  rows[1].units[0].end=4550;
  rows[2].start=4550;
  rows[2].end=8550;
  for (const u of rows[2].units) { u.start-=3450; u.end-=3450; }
  const cues=compileFocalCutStoryboard(rows,{getLine:i=>({sectionRole:i===1 ? 'chorus' : 'verse'})});
  const interjection=cues[1];
  assert.equal(interjection.text,'啊');
  assert.ok(camera(interjection,4.1).invert);
  assert.equal(interjection.transition,'cut');
  assert.equal(interjection.shots.length,1);
  const handoff=interjection.visibleStart;
  const before=camera(cues[0],handoff), after=camera(interjection,handoff);
  for (const prop of ['x','y','viewH','roll','mask','halftoneAngle']) assert.equal(before[prop],after[prop]);
  assert.equal(interjection.layout.glyphs.at(-1).ch,'啊');
  assert.equal(interjection.layout.glyphs.at(-1).start,4);
  assert.equal(interjection.layout.glyphs,cues[0].layout.glyphs);
});

test('Rotated type stays inside the usable screen, away from caption, title bar and split',()=>{
  const stage={top:90/720,bottom:171/720};
  const cues=[...phrases(12,'verse'),...phrases(12,'chorus')];
  for (const c of cues) for (const s of c.shots) {
    const b=c.layout.bounds;
    for (const aspect of [.5,1.25,1280/720,3]) for (const fontSize of [.6,1.8]) {
      for (const phase of [0,.55,.999]) {
        const t=s.start+(s.end-s.start)*phase;
        const a=evaluateFocalCutCamera(c,t,aspect,1,1.4,{fontSize},stage);
        const cos=Math.cos(a.roll),sin=Math.sin(a.roll);
        for (const x of [b.minX,b.maxX]) for (const y of [b.minY,b.maxY]) {
          const u=((x-a.x)*cos+(y-a.y)*sin)/(aspect*(a.split?.ratio||1)*a.viewH);
          const v=.5+((y-a.y)*cos-(x-a.x)*sin)/a.viewH;
          assert.ok(Math.abs(u)<=.450001,'outside horizontal safe area: '+s.kind);
          assert.ok(v>stage.bottom && v<1-stage.top,'outside vertical safe area: '+s.kind);
        }
        if (aspect<1.18) assert.equal(a.split,null);
      }
    }
  }
});

test('The circular macro aperture fits the entire English word even on ultrawide screens',()=>{
  const lines=Array.from({length:12},(_,i)=>{
    const row=line(i,['stay',' ','a',' ','little',' ','longer',' ','tonight']);
    for (const u of row.units) u.isSpace=u.text===' ';
    return row;
  });
  const cues=compileFocalCutStoryboard(lines,{getLine:()=>({sectionRole:'chorus'})});
  let checked=0;
  for (const c of cues) for (const s of c.shots.filter(s=>s.loupe===1)) {
    const t=(s.start+s.end)/2;
    const cam=evaluateFocalCutCamera(c,t,3,0,1,{},{top:.15,bottom:.3});
    const lens=cam.split;
    const word=c.layout.words.filter(w=>w.start<=t).at(-1);
    const shown=c.layout.glyphs.slice(lens.first,lens.first+lens.count).map(g=>g.ch).join('');
    assert.equal(shown,word.text);
    assert.ok(Math.hypot(word.w,word.h)<=.77*cam.height*lens.viewH);
    checked++;
  }
  assert.ok(checked>0);
});

test('Reduced motion holds the camera and gates; seek and word changes do not drift',()=>{
  for (const cue of phrases(12,'chorus','calm')) {
    for (const s of cue.shots) {
      const first=camera(cue,s.start,{reducedMotion:true});
      const last=evaluateFocalCutCamera(cue,s.end-.01,1.7,1,1.4,{reducedMotion:true});
      for (const prop of ['x','y','viewH','roll','progress','flood','mask']) {
        assert.equal(first[prop],last[prop],s.kind+': '+prop);
      }
      assert.deepEqual(camera(cue,s.start,{reducedMotion:true}),first);
    }
  }
});

test('Sky, correspondence and clock plates retain their subjects; interludes contain real studies',()=>{
  const rows=['看那片星空','一封信','时间慢慢走'].map((text,i)=>{
    const r=line(i,Array.from(text));
    r.units[0].isEmotion=true;
    return r;
  });
  const cues=compileFocalCutStoryboard(rows);
  assert.deepEqual(cues.slice(0,3).map(c=>c.print?.kind),[6,7,8]);
  const longBreak=compileFocalCutStoryboard([line(0,['I']),line(10,['you'])]);
  const page=longBreak.find(c=>c.sectionRole==='interlude');
  const studies=page.shots.filter(s=>s.study>=0);
  assert.deepEqual(studies.map(s=>s.study),[0,1]);
  const plans=studies.map(s=>buildCueVisualPlan(page,[1,0,0],true,true,s.study));
  assert.ok(plans.every(p=>p.staticShapes.length>4));
  assert.notDeepEqual(plans[0].staticShapes,plans[1].staticShapes);
});

test('A full glyph atlas reuses stale slots, never UVs already packed for this frame',()=>{
  const atlas=new FocalCutGlyphAtlas();
  const entries=Array.from({length:128},(_,i)=>atlas.getGlyph(String.fromCharCode(0x4e00+i)));
  const first=atlas.getGlyph('一');
  assert.equal(first,entries[0]);
  const next=atlas.getGlyph('A');
  assert.equal(next.slot,entries[1].slot);
  assert.equal(atlas.getGlyph('一'),first);
  assert.equal(atlas.map.size,128);
  atlas.reserve(200);
  const dense=Array.from({length:200},(_,i)=>atlas.getGlyph(String.fromCharCode(0x5000+i)));
  assert.equal(new Set(dense.map(g=>g.slot)).size,200);
  assert.ok(atlas.width<=2048 && atlas.height<=2048);
});

test('Poster freezes the selected spread line, not its partner or the next preroll, then restores time',()=>{
  const cues=compile('normal');
  const vis={viewContainer:{},cues,_vw:720,_vh:960,_lastSec:13.5,
    _renderAtTime(t,beat,energy,cam,cue){this.frame={t,cam,cue}},
    update(time){this.restoreTime=time}};
  for (const i of [0,1,2]) {
    const release=FocalCutVisualizer.prototype.stageForPoster.call(vis,i);
    assert.equal(vis._posterLocked,true);
    assert.equal(vis.frame.cue.layout.glyphs.map(g=>g.ch).join(''),lyrics[i].text);
    assert.equal(vis.frame.cue.lineIndex,i);
    assert.equal(vis.frame.cam.print,cues[i].print);
    assert.ok(vis.frame.t>cues[i].endSec);
    release();
    assert.equal(vis._posterLocked,false);
    assert.equal(vis.restoreTime,13.5);
  }
});

function timedSyllables(text, step) {
  return Array.from(text, (ch, i) => {
    const start = i * step, end = start + step;
    return {lineIndex: i, text: ch, start, end, translation: 'T'+i,
      units: [{text: ch, start, end}]};
  });
}

test('Fast syllables share the same physical take, including alternating detector labels', () => {
  const rows = timedSyllables('我你他', 210);
  const direction = {getLine: i => ({sectionRole: i % 2 ? 'chorus' : 'verse'})};
  for (const rate of ['normal', 'intense', 'calm']) {
    const pages = compileFocalCutStoryboard(rows, direction, 411, rate).slice(0, 3);
    const first = pages[0];
    assert.equal(first.layout.glyphs.map(g => g.ch).join(''), '我你他');
    assert.deepEqual(first.spread.captions.map(row => row.translation), ['T0','T1','T2']);
    for (const [i, page] of pages.entries()) {
      assert.equal(page.spread, first.spread);
      assert.equal(page.layout.glyphs, first.layout.glyphs);
      assert.equal(page.layout.face, first.layout.face);
      assert.equal(page.soloLayout.glyphs[0].ch, rows[i].text);
      assert.equal(page.layout.glyphs[i].start, rows[i].start / 1000);
      assert.equal(page.layout.glyphOffset, i);
      assert.equal(page.transition, 'cut');
      assert.equal(page.shots.length, 1);
      assert.ok(page.visibleEnd > page.visibleStart);
      const t = page.visibleStart;
      const before = camera(first, t), after = camera(page, t);
      for (const key of ['x', 'y', 'viewH', 'roll', 'mask', 'invert', 'progress']) {
        assert.equal(before[key], after[key]);
      }
      if (i > 0) assert.equal(pages[i-1].visibleEnd, t);
    }
  }
});

test('A rapid run is balanced across measures, with no isolated tail or lost poster index', () => {
  for (const length of [7, 8, 13, 17]) {
    const cues = compileFocalCutStoryboard(timedSyllables('声'.repeat(length), 140), null, 5)
      .filter(c => c.lineIndex >= 0);
    assert.equal(cues.length, length);
    for (const [i, cue] of cues.entries()) {
      assert.equal(cue.lineIndex, i);
      assert.ok(cue.layout.glyphs.length >= 2 && cue.layout.glyphs.length <= 6);
      assert.equal(cue.layout.glyphs[cue.layout.glyphOffset].start, i * 140 / 1000);
    }
  }
});

test('The same lyric is a folio, a display refrain and a timed manuscript, not three plate swaps', () => {
  const rows = Array.from({length:3}, (_, i) => line(i, Array.from('揉碎月光写成信')));
  const roles = ['verse', 'chorus', 'bridge'];
  const [verse, hook, score] = compileFocalCutStoryboard(rows, {getLine: i => ({sectionRole: roles[i]})});
  assert.deepEqual([verse,hook,score].map(c => c.layout.face), ['body','display','score']);
  assert.deepEqual([verse,hook,score].map(c => c.layout.composition), ['column-block','marquee','score']);
  assert.equal(score.shots.length, 1);
  assert.equal(score.shots[0].kind, 'legato');
  assert.equal(score.print, undefined);
  const plan = buildCueVisualPlan(score, [.8,.25,.2]);
  assert.equal(plan.rule.first, score.startSec);
  assert.equal(plan.rule.last, score.endSec);
  assert.ok(plan.rule.y < Math.min(...score.layout.glyphs.map(g => g.y - g.scale * .5)));
  const buffer = new Float32Array(1024);
  const frame = time => {
    const count = packFrameShapesToBuffer(buffer, plan, score, time, 0, [.8,.25,.2]);
    return buffer[(count - 1) * 16];
  };
  const middle = frame(10);
  assert.ok(frame(9) < middle && frame(11) > middle);
  assert.equal(frame(10), middle);
});

test('Typeface metrics and atlas slots distinguish the same letter in three editions', () => {
  const atlas = new FocalCutGlyphAtlas();
  const entries = ['body','display','score'].map(face => atlas.getGlyph('R', false, face));
  assert.equal(new Set(entries.map(g => g.slot)).size, 3);
  assert.equal(atlas.getGlyph('R'), entries[0]);
  const layout = layoutCueInWorld(line(0,['Thin']), 13, true, 'marquee', (ch, face) => {
    assert.equal(face, 'display');
    return ch === 'i' ? .23 : .69;
  });
  assert.deepEqual(layout.glyphs.map(g => g.adv), [.69,.69,.23,.69]);
  assert.equal(layout.glyphs[0].fillStart, 0);
  assert.equal(layout.glyphs.at(-1).fillEnd, 4);
  assert.equal(layout.words[0].text, 'Thin');
  for (const [i, g] of layout.glyphs.entries()) {
    if (i) assert.equal(g.fillStart, layout.glyphs[i-1].fillEnd);
    assert.ok(g.fillStart < g.fillEnd);
  }
});

test('Balanced CJK rows do not strand closing punctuation', () => {
  const row = line(0, Array.from('月光慢慢越过窗台'));
  row.cutCards = ['月光','慢慢','越过','窗台'].map((text, i) => ({text, start: i*1000}));
  const glyphs = layoutCueInWorld(row, 6, false, 'column-block').glyphs;
  assert.deepEqual(glyphs.map(g => g.y === glyphs[0].y), [true,true,true,true,false,false,false,false]);
  for (const composition of ['spine','column-block','marquee','score','focal-hero']) {
    const fixture = line(0, Array.from('风吹过窗台，轻轻落下。'));
    const glyphs = layoutCueInWorld(fixture, 5, false, composition).glyphs;
    for (const [i, g] of glyphs.entries()) {
      if (g.ch === '，' || g.ch === '。') assert.equal(g.y, glyphs[i-1].y);
    }
  }
});

test('Narrow stages reserve the workspace rail, offset control and every wrapped subtitle row', () => {
  const rows = ['长夜里我们写下的那一封信','灯影摇晃','我依然记得今天的风','雨后的街角'].map((s,i) => line(i, Array.from(s)));
  const cues = compileFocalCutStoryboard(rows, dir, 322).filter(c => c.lineIndex >= 0);
  for (const [width, height, pad] of [[412,844,76],[840,484,76],[1240,760,76]]) {
    const stage = {width,side:pad/width,top:96/height,bottom:210/height};
    for (const cue of cues) for (const s of cue.shots) {
      const cam = evaluateFocalCutCamera(cue, s.start, width/height, 1, 1.4, {fontSize:1.8}, stage);
      if (width < 680) assert.equal(cam.split, null);
      const b = cue.layout.bounds;
      const c = Math.cos(cam.roll), d = Math.sin(cam.roll);
      for (const x of [b.minX,b.maxX]) for (const y of [b.minY,b.maxY]) {
        const u = ((x-cam.x)*c + (y-cam.y)*d) / cam.viewH * height;
        const v = height * (.5 + ((y-cam.y)*c - (x-cam.x)*d) / cam.viewH);
        const half = width * (cam.split?.ratio || 1) * .5;
        assert.ok(Math.abs(u) <= half - pad + 1e-5, s.kind + ': rail');
        assert.ok(v >= 210 && v <= height - 96, s.kind + ': caption');
      }
    }
  }
});

test('A poster returns to the managed lyric clock, even when playback progressed under the lock', () => {
  const vis = {viewContainer: {}, cues: compile('normal'), _vw: 1280, _vh: 720, _lastSec: 2.35,
    _renderAtTime() { this.renders = (this.renders || 0) + 1; },
    update(time) { this.restored = time; }};
  const unlock = FocalCutVisualizer.prototype.stageForPoster.call(vis, 1);
  FocalCutVisualizer.prototype.onUpdate.call(vis, 2845);
  assert.equal(vis.renders, 1);
  unlock();
  assert.equal(vis.restored, 2.845);
});

test('Display titles do not headline a line of articles or cut away to a comma', () => {
  const row = line(0, ['Something',' ','in',' ','the',' ','morning',' ','air']);
  for (const u of row.units) u.isSpace = u.text === ' ';
  const cue = compileFocalCutStoryboard([row], {getLine: () => ({sectionRole: 'chorus'})})[0];
  const spotlight = cue.layout.glyphs.filter(g => g.spot).map(g => g.ch).join('');
  assert.doesNotMatch(spotlight, /^(?:in|the|inthe)$/i);
  for (const s of cue.shots.slice(1)) assert.doesNotMatch(cue.layout.words[s.wordIdx].text, /^(?:the|in|,)$/i);
});
