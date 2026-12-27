import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MistVisualizer,mistAge,mistClock,mistFocus,mistIndex,mistPhrases,rowsFor} from '../../web/src/core/visualizers/MistVisualizer.js';
import {beadOpacity,dropY} from '../../web/src/core/visualizers/mistWindow.js';
import {fitNotes,fitWriting,letters} from '../../web/src/core/visualizers/mistLayout.js';
import {latinAdvance,penPlan,tracePen} from '../../web/src/core/visualizers/mistWriting.js';
import {APPEARANCE_MODE_MAP,collectSchemaModeVars} from '../../web/src/config/appearanceSchema.js';
import {MODE_FIELDS_BY_MODE} from '../../web/src/core/vfxRecipe.js';

test('Mist follows the latest cue across pauses, seeks and overlaps',()=>{
  const lines = [{start:1000},{start:2100,end:5200},{time:3100}];
  assert.deepEqual([0,1300,2500,3100,3900,1300,3100].map(ms=>mistIndex(lines,ms)),[-1,0,1,2,2,0,2]);
  assert.equal(mistIndex([],0),-1);
});

test('Wiping holds between words and interpolates plain LRC',()=>{
  const line = {start:1000,words:[{word:'a',startTime:1000,endTime:1800},{text:'b',start:2500,duration:500}]};
  const clock = mistClock(line,'a b',4000);
  assert.deepEqual([0,1400,2000,2750,3000].map(t=>clock.at(t)),[0,.5,1,2,3]);
  assert.equal(mistClock({time:500},'风来',3500).at(2000),1);
});

test('Mist balances short verses, ignores blank cues and restarts after a rest',()=>{
  const lines=[0,3000,6000,9000,16000,19000,22000].map(start=>({start,end:start+3000,text:'雨'}));
  lines.splice(4,0,{start:12000,text:' '});
  const cues=mistPhrases(lines);
  assert.deepEqual(cues.map(c=>c.count),[2,2,2,2,3,3,3]);
  assert.deepEqual(cues.map(c=>c.slot),[0,1,0,1,0,1,2]);
  assert.equal(cues[4].index,5);
  assert.ok(cues[3].gone<=16000);
  assert.deepEqual(mistPhrases([]),[]);
});

test('Old strokes remain at handoff and mist over before their band is reused',()=>{
  const lines=Array.from({length:6},(_,i)=>({text:'雨',start:i*4000,end:(i+1)*4000}));
  const [a,b,c]=mistPhrases(lines);
  assert.equal(mistAge(a,4000).strength,1);
  assert.ok(mistAge(a,9000).strength>0 && mistAge(a,9000).strength<1);
  assert.equal(mistAge(a,12000).strength,0);
  assert.ok(mistAge(b,12000).strength>0);
  assert.equal(mistAge(c,12000).strength,1);
  assert.ok(a.gone<b.gone && b.gone<c.gone && c.gone<=20000);
  const shorter=mistPhrases(lines.slice(0,5));
  assert.ok(shorter[1].gone<=shorter[3].start);
});

test('Narrow windows keep a balanced last row and avoid leading punctuation',()=>{
  const wrap = s=>rowsFor(Array.from(s),Array(s.length).fill(1),6);
  assert.deepEqual(wrap('你说过要陪我一起去看那片海'),[[0,6],[6,13]]);
  assert.deepEqual(wrap('春天很美，真的'),[[0,5],[5,7]]);
});

test('Mist groups punctuation, emphasizes a refrain, and pans continuously across a seek',()=>{
  const cues=mistPhrases(['风','雨。','一片云','雨。','清晨','日落'].map((text,i)=>({text,start:i*3000,end:i*3000+3000})));
  assert.equal(cues[0].count,2);
  assert.ok(cues[0].hero && cues[3].hero);
  assert.ok(cues[0].indent<0 && cues[3].indent>0);
  assert.equal(mistFocus(cues,1,6000),mistFocus(cues,2,6000));
  assert.equal(mistFocus(cues,1,4950),0);
  assert.equal(mistFocus([],-1,0),0);
});

test('Condensation stays faint throughout the writing area',()=>{
  const edge=beadOpacity(.02,.08);
  for (const y of [.26,.44,.62]) assert.ok(beadOpacity(.5,y)<edge*.2);
});

test('Mist manuscript has proportional advances, word spaces and true descenders',()=>{
  assert.ok(latinAdvance('i')<latinAdvance(' ') && latinAdvance(' ')<latinAdvance('o'));
  assert.ok(latinAdvance('o')<latinAdvance('m'));
  assert.equal(latinAdvance('雨'),undefined);
  for (const c of 'abcdefghijklmnopqrstuvwxyz') {
    const points=penPlan(c).strokes.flatMap(stroke=>stroke.points);
    const bottom=Math.max(...points.map(p=>p[1]));
    if ('gjpqy'.includes(c)) assert.ok(bottom>.92,c);
    else assert.ok(bottom>=.75 && bottom<.8,c);
  }
});

test('All Mist settings are included in visual recipes',()=>{
  assert.equal(APPEARANCE_MODE_MAP.mist.family,'editorial');
  for (const key of collectSchemaModeVars('mist')) assert.ok(MODE_FIELDS_BY_MODE.mist.includes(key),key);
});
test('A fingertip follows the first horizontal before lifting to the second stroke',()=>{
  const plan=penPlan('二');
  assert.equal(plan.strokes.length,2);
  const [first,second]=plan.strokes;
  const moves=[];
  const brush={beginPath(){},stroke(){},moveTo(x,y){ moves.push([x,y]); },lineTo(){}};
  const mid=first.end/plan.total/2;
  const tip=tracePen(brush,plan,mid);
  assert.equal(moves.length,1);
  assert.ok(tip[0]>moves[0][0] && tip[0]<first.points.at(-1)[0]);
  assert.ok(second.start>first.end);
  moves.length=0;
  tracePen(brush,plan,1);
  assert.equal(moves.length,2);
  assert.deepEqual(tracePen(brush,plan,mid),tip);
});

test('Mist pen paths are finite and do not split unsupported symbols',()=>{
  for (const c of '我在等风来ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz') {
    const {total,strokes}=penPlan(c);
    assert.ok(total>0 && Number.isFinite(total),c);
    assert.ok(strokes.every(s=>s.end>s.start),c);
  }
  assert.equal(penPlan('🌙').total,0);
});

test('Portrait lyrics can use the height instead of shrinking below the translation',()=>{
  const text='This is a very long English line stretching beyond the usual width of the window at dusk';
  const chars=letters(text);
  const fit=fitWriting(chars,chars.map(c=>latinAdvance(c)),null,240,175,40);
  assert.ok(fit.rows.length>=3 && fit.rows.length<=4);
  assert.ok(fit.size>=20);
  assert.ok(fit.size*(1+1.22*(fit.rows.length-1))<=175.001);
  assert.ok(fit.block<=240.001);
  assert.equal(fit.rows.map(r=>r.s).join(' '),text);
  for (const {a,b,s} of fit.rows) assert.equal(chars.slice(a,b).join(''),s);
});

test('Mist wraps joined scripts at words and preserves grapheme offsets',()=>{
  const text='ما زال المطر على زجاج المساء';
  const chars=letters(text);
  const measure=s=>letters(s).length*.5;
  const fit=fitWriting(chars,chars.map(measure),measure,240,116,36);
  assert.equal(fit.rows.length,2);
  assert.equal(fit.rows.map(r=>r.s).join(' '),text);
  assert.deepEqual(letters('雨👩‍🚀e\u0301月'),['雨','👩‍🚀','e\u0301','月']);
});

test('Bilingual captions wrap without horizontal glyph compression',()=>{
  const subs=[
    {text:'Reflected stars and the last return ticket in our hands',roman:false},
    {text:'dào yìng zài hé miàn shàng de xīng guāng hé wǒ men shǒu lǐ zuì hòu yī zhāng huí chéng chē piào',roman:true},
  ];
  const measure=s=>Array.from(s).length*.5;
  const {notes,total}=fitNotes(subs,measure,240,79,15);
  assert.ok(total<=79.001 && notes.length>=4);
  for (const {text,roman} of subs) {
    const rows=notes.filter(n=>n.roman===roman);
    assert.equal(rows.map(n=>n.s).join(' '),text);
    assert.ok(rows.every(n=>n.width<=240.001 && n.size>=10));
    assert.ok(rows.every(n=>Math.abs(n.width-measure(n.s)*n.size)<.001));
  }
  assert.ok(notes[0].size>notes.at(-1).size);
});

test('Sliding droplets stick, slip and wrap entirely outside the glass',()=>{
  for (const bend of [0,1.06,3.1,5.24]) {
    const samples=Array.from({length:1000},(_,i)=>dropY(i/1000,bend));
    assert.ok(samples[0]<0 && samples.at(-1)>1.18);
    assert.ok(samples.every((y,i)=>!i || y>=samples[i-1]));
    assert.ok(Math.abs(dropY(5.375,bend)-dropY(.375,bend))<1e-12);
  }
  assert.notEqual(dropY(.5,2),dropY(.5,.5));
});

test('Handoff softens the old ink while preserving the end of the verse',()=>{
  const [first]=mistPhrases([0,4000,8000].map(start=>({text:'窗',start,end:start+4000})));
  assert.equal(mistAge(first,4000).strength,1);
  assert.ok(mistAge(first,4800).strength<.5);
  assert.ok(mistAge(first,8000).strength>0);
});

test('Reduced motion does not redraw a static pane on repeated ticks or reverse seeks',()=>{
  const v=new MistVisualizer();
  let draws=0;
  Object.assign(v,{
    pages:new Map(), reduce:{matches:true}, viewContainer:{setAttribute(){}},
    scene(){ draws++; },
  });
  for (const t of [0,.05,1,3,.2]) v.update(t);
  assert.equal(draws,1);
  v.reduce.matches=false;
  v.update(.3);
  assert.equal(draws,2);
});
