import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_SETTINGS } from '../../web/src/config/defaults.js';
import { APPEARANCE_MODE_MAP, collectSchemaModeVars } from '../../web/src/config/appearanceSchema.js';
import { FULL_BLEED_MODES, TEXT_SAFE_MODES } from '../../web/src/core/lyricPoster.js';
import { MODE_FIELDS_BY_MODE, VIEW_MODES } from '../../web/src/core/vfxRecipe.js';
import { VisualizerManager } from '../../web/src/core/visualizers/VisualizerManager.js';
import {
  compileLinebreak, linebreakAt, verifiedLinebreakWords,
} from '../../web/src/core/visualizers/linebreakTimeline.js';
import {
  layoutLinebreak, splitLinebreakPhrase, wrapLinebreak,
} from '../../web/src/core/visualizers/linebreakType.js';
import { inkSnapshotKey, linebreakWordInk } from '../../web/src/core/visualizers/linebreakPrint.js';
import { LINEBREAK_INK } from '../../web/src/core/visualizers/linebreakScene.js';
import { linebreakShotAt } from '../../web/src/core/visualizers/linebreakScore.js';

const make = (original, start, end, extra) => ({ original, start, end, ...extra });
const timed = [
  { text: '把', start: 2450, end: 2650 },
  { text: '整条街', start: 2710, end: 3340 },
  { text: '折进', start: 3480, end: 4200 },
  { text: '一封信', start: 4350, end: 5250 },
];
const sample = [
  make('作词:匿名', 0, 90),
  make('门外灯已熄', 100, 940),
  make('夜色很轻', 1110, 2270),
  make('把整条街折进一封信', 2330, 5360, { words: timed }),
  make('另一条街的最后一盏灯', 11200, 15600),
];

const file = name => readFileSync(new URL(name, import.meta.url), 'utf8');
test('Linebreak is optional, lazy-loaded, and registered for the picker, preview, recipes and poster safe-fit', async () => {
  const html = file('../../web/index.html');
  const css = file('../../web/src/styles/linebreak.css');
  assert.match(html, /<button type="button" class="view-mode-card" data-mode="linebreak">/);
  assert.match(html, /src\/styles\/linebreak\.css/);
  assert.match(css, /url\("\.\.\/img\/modes\/linebreak\.svg"\)/);
  const build = await new VisualizerManager().preload('linebreak');
  assert.equal(build.prototype.getModeId(), 'linebreak');
  assert.equal(APPEARANCE_MODE_MAP.linebreak.label, '折行 · Linebreak');
  assert.ok(VIEW_MODES.includes('linebreak') && FULL_BLEED_MODES.has('linebreak') && TEXT_SAFE_MODES.has('linebreak'));
  const props = Object.keys(DEFAULT_SETTINGS.modeSettings.linebreak).sort();
  assert.deepEqual(collectSchemaModeVars('linebreak').sort(), props);
  assert.deepEqual(MODE_FIELDS_BY_MODE.linebreak.slice().sort(), props);
  assert.match(file('../../web/src/core/previewEngine.js'), /linebreak: defaultVisModeVar\('linebreak'\)[\s\S]*'view-linebreak'/);
});

test('The retired mode has no picker, renderer, workshop, recipe or poster entry', () => {
  const mode = 'exposure';
  assert.doesNotMatch(file('../../web/index.html'), /data-mode="exposure"|styles\/exposure\.css/);
  assert.equal(new VisualizerManager().has(mode), false);
  assert.equal(APPEARANCE_MODE_MAP[mode], undefined);
  assert.equal(DEFAULT_SETTINGS.modeSettings[mode], undefined);
  assert.equal(MODE_FIELDS_BY_MODE[mode], undefined);
  assert.ok(!VIEW_MODES.includes(mode) && !FULL_BLEED_MODES.has(mode) && !TEXT_SAFE_MODES.has(mode));
});

test('Linebreak does not guess a chorus from line index, volume, or a lone nearby repeat', () => {
  const inputs = [
    ...sample, make('只在梦里寻你', 18000, 22100), make('只在梦里寻你', 22400, 26700),
  ];
  const actual = compileLinebreak(inputs);
  assert.equal(actual.length, 6);
  assert.deepEqual(actual.map(c => c.kind), Array(6).fill('letter'));
  assert.deepEqual(actual.map(c => c.source), [1, 2, 3, 4, 5, 6]);
  assert.equal(compileLinebreak(inputs, [{ start: NaN, end: 25 }])[2].kind, 'letter');
  const trusted = compileLinebreak(inputs, [{ start: 2.33, end: 5.36 }]);
  assert.deepEqual(trusted.map(c => c.kind), ['letter', 'letter', 'press', 'letter', 'letter', 'letter']);
  assert.ok(trusted[2].words.length);
});

test('Linebreak identifies a separated repeated phrase pair, not unrelated equal timestamps', () => {
  const lines = [
    make('把整条街', 1000, 2250), make('折进一封信', 2450, 3430),
    make('等公交车', 4300, 5500),
    make('把整条街', 21300, 22600), make('折进一封信！', 22800, 24500),
    make('前一行该让位', 31000, 32500), make('后一行在这儿', 31000, 32800),
    make('错误时间', Infinity, 36500),
  ].map(Object.freeze);
  const actual = compileLinebreak(Object.freeze(lines));
  assert.deepEqual(actual.map(c => [c.source, c.kind]), [
    [0, 'press'], [1, 'press'], [2, 'letter'], [3, 'press'], [4, 'press'], [6, 'letter'],
  ]);
});

test('Linebreak’s rests use actual lyric ends and restore deterministically on a rewind', () => {
  const score = compileLinebreak(sample, [{ start: 2.33, end: 5.36 }]);
  assert.equal(linebreakAt(score, 50).kind, 'empty');
  assert.equal(linebreakAt(score, 1110).kind, 'letter');
  assert.equal(linebreakAt(score, 2329).kind, 'letter');
  assert.equal(linebreakAt(score, 2330).kind, 'press');
  assert.equal(linebreakAt(score, 3220).amount, 1);
  assert.equal(linebreakAt(score, 6000).kind, 'echo');
  assert.equal(linebreakAt(score, 9000).kind, 'empty');
  assert.equal(linebreakAt(score, 11200).kind, 'letter');
  assert.deepEqual(linebreakAt(score, 4600), linebreakAt(score, 4600));
  const noEnd = compileLinebreak([make('行级词', 1), make('下一句', 12000)]);
  assert.equal(linebreakAt(noEnd, 9500).kind, 'letter', 'line-only LRC with no end cannot prove a vocal break');
});

test('Linebreak accepts real timing only for matching original lyrics in bounds, retaining intact English and CJK', () => {
  assert.deepEqual(verifiedLinebreakWords(sample[3], sample[3].original).map(w => [w.at,w.to]),
    [[0,1],[1,4],[4,6],[6,9]]);
  assert.deepEqual(verifiedLinebreakWords({ ...sample[3], wordTiming: 'synthesized' }, sample[3].original), []);
  assert.deepEqual(verifiedLinebreakWords(sample[3], '把这整条街折进一封信'), []);
  assert.deepEqual(verifiedLinebreakWords(sample[3], sample[3].original, 2400, 4800), []);
  assert.deepEqual(verifiedLinebreakWords(make('stay, then go',0,2400,{
    words:[{text:'stay',start:100,end:500},{text:'then',start:650,end:840},{text:'go',start:900,end:1400}],
  }),'stay, then go').map(w => [w.at,w.to]),[[0,4],[6,10],[11,13]]);
  assert.equal(linebreakWordInk({ start: 3000, end: 4000 }, 3000, false), 0);
  assert.equal(linebreakWordInk({ start: 3000, end: 4000 }, 3520, false), .52);
  assert.equal(linebreakWordInk({ start: 3000, end: 4000 }, 3520, true), 1);
  assert.equal(linebreakWordInk({ start: 3000, end: 4000 }, 2800, false), 0);
});

test('Linebreak wraps natural CJK punctuation and does not split short hooks or English words for the press shape', () => {
  const measure = s => s.length * 10;
  const ci = '在末班车离开以前，我把那个没寄出去的晚上和路灯一起留在信封里。';
  const rows = wrapLinebreak(ci, 112, measure);
  assert.equal(rows.map(r => r.text).join(''), ci);
  assert.ok(rows.every(r => !/^[、。，；！？）]/u.test(r.text) && r.width <= 112));
  assert.equal(rows[0].text.at(-1), '，');
  const en = wrapLinebreak('Before the last train leaves, I fold the street.', 200, measure);
  assert.ok(en.every(r => /^(Before|the|I|train|leaves|fold|street)/u.test(r.text)));
  const semantic = '把整条街折进一封信';
  assert.equal(semantic.slice(0,splitLinebreakPhrase(semantic,measure)), '把整条街');
  for (const lyric of ['灯塔望着潮汐', '锦鲤游过青莲', '月光停在纸鹤肩上']) {
    const cut = splitLinebreakPhrase(lyric,measure);
    assert.ok(cut > 0);
    assert.doesNotMatch(lyric.slice(cut), /^[着过鹤]/u);
  }
  assert.equal(splitLinebreakPhrase('Oh',measure),0);
  assert.equal(splitLinebreakPhrase('一封信',measure),0);
});

function mockContext() {
  return {
    font: '', textBaseline:'alphabetic', textAlign:'left', direction:'ltr',
    measureText(text) {
      const px = Number(this.font.match(/([\d.]+)px/u)?.[1]) || 20;
      const width = [...text].reduce((sum,ch)=>sum+(/[\u3400-\u9fff\u3040-\u30ff]/u.test(ch)?1:/\s/u.test(ch)?.32:.52)*px,0);
      return { width, actualBoundingBoxAscent: px*.78, actualBoundingBoxDescent: px*.11 };
    },
  };
}
test('Linebreak keeps split lyrics and their timing clear of the plane on wide and tall stages', () => {
  const model = { ...compileLinebreak(sample, [{ start: 2.33, end: 5.36 }])[2], shot: 'flight' };
  const ctx = mockContext();
  for (const [width,height,left,right,top,bottom] of [[1366,768,125,1241,100,640],[390,844,66,324,123,710],[860,360,75,785,104,225]]) {
    const layout = layoutLinebreak(ctx, model, null, 'press', { width,height,left,right,top,bottom });
    assert.equal(layout.overflow,false);
    assert.equal(layout.rows.map(r=>r.text).join(''), sample[3].original);
    assert.ok(layout.rows.every(r=>r.y+r.descent<=bottom && r.x>=left && r.x+r.width<=right));
    const { stacked, span, x, y } = layout.scene;
    assert.equal(stacked, height > width);
    assert.ok(layout.rows.every(r => stacked ? r.y - r.ascent >= y + span * .4 : r.x + r.width <= x - span * .55));
    assert.notEqual(inkSnapshotKey(layout,3200,false,false),inkSnapshotKey(layout,4450,false,false));
    assert.equal(layout.rows[0].ink.at(-1).end,timed[1].end);
    assert.equal(layout.rows.at(-1).ink[0].start,timed[2].start);
  }
});

test('Linebreak preserves native RTL shaping and reverses progression geometry without reversing text', () => {
  const original='المدينة تنام';
  const source=make(original,1000,3000,{words:[
    {text:'المدينة',start:1000,end:1900},{text:'تنام',start:1900,end:2870},
  ]});
  const model={...compileLinebreak([source])[0],shot:'flight'};
  const f={width:620,height:410,left:60,right:560,top:70,bottom:340};
  const layout=layoutLinebreak(mockContext(),model,null,'letter',f);
  assert.equal(layout.isRtl,true);
  assert.equal(layout.rows[0].text,original);
  assert.equal(layout.rows[0].dir,'rtl');
  assert.equal(layout.rows[0].x+layout.rows[0].width,f.right);
  assert.ok(layout.rows[0].ink[0].x0 > layout.rows[0].ink[1].x0);
});

test('Verse breaks keep a whole phrase, manual line breaks and independent translations', () => {
  const frame = { width: 1280, height: 720, left: 125, right: 1155, top: 110, bottom: 605 };
  const [cue] = compileLinebreak([make('把整条街折进一封信', 0, 5400, {
    translation: 'The whole street in a letter', romaji: 'bǎ zhěng tiáo jiē',
  })]);
  const ctx = mockContext();
  const verse = layoutLinebreak(ctx, cue, null, 'letter', frame, { showTranslation: false, showRomaji: true });
  assert.deepEqual(verse.rows.map(row => row.text), ['把整条街', '折进一封信']);
  assert.ok(verse.rows[1].x > verse.rows[0].x);
  assert.deepEqual(verse.captions.map(row => row.text), [cue.romaji]);
  const forced = layoutLinebreak(ctx, { ...cue, text: '把整条街折进\n一封信' }, null, 'letter', frame);
  assert.deepEqual(forced.rows.map(row => row.text), ['把整条街折进', '一封信']);
  assert.deepEqual(forced.captions.map(row => row.text), [cue.translation]);
});

test('Long English lines balance the last two rows without losing their source offsets', () => {
  const text = 'Before the last train leaves,';
  const rows = wrapLinebreak(text, 22, s => s.length);
  assert.deepEqual(rows.map(row => row.text), ['Before the last', 'train leaves,']);
  for (const row of rows) assert.equal(text.slice(row.at, row.to), row.text);
});

test('Long bilingual verses fit the workshop preview, narrow screens and large font setting', () => {
  const [cue] = compileLinebreak([make('在末班车离开以前，我把那个没寄出去的晚上和路灯一起留在信封里。', 0, 5000, {
    translation: 'The evening and the lamp, together in an envelope.', romaji: 'zài mò bān chē lí kāi yǐ qián',
  })]);
  for (const frame of [
    { width: 384, height: 250, left: 38, right: 346, top: 25, bottom: 218 },
    { width: 390, height: 800, left: 76, right: 314, top: 107, bottom: 651 },
    { width: 1024, height: 576, left: 100, right: 924, top: 109, bottom: 465 },
  ]) {
    const layout = layoutLinebreak(mockContext(), cue, null, 'letter', frame, { fontSize: 1.5, showRomaji: true });
    assert.equal(layout.overflow, false);
    assert.equal(layout.rows.map(row => row.text).join(''), cue.text);
    let bottom = layout.scene.top;
    for (const row of layout.all) {
      assert.ok(row.y - row.ascent >= bottom - .01);
      assert.ok(row.x >= layout.scene.left && row.x + row.width <= layout.scene.right + 1);
      bottom = row.y + row.descent;
    }
    assert.ok(bottom <= layout.scene.bottom + 1);
  }
});

test('Linebreak ink has readable luminance contrast independent of hue', () => {
  const l = hex=>[.2126,.7152,.0722].reduce((n,c,i)=>{
    const s=parseInt(hex.slice(1+i*2,3+i*2),16)/255;
    return n+c*(s<.04045?s/12.92:((s+.055)/1.055)**2.4);
  },0);
  const ink=LINEBREAK_INK;
  const ratio=(a,b)=>(Math.max(l(a),l(b))+.05)/(Math.min(l(a),l(b))+.05);
  for (const color of [ink.navy, ink.cobalt, ink.coral, ink.quiet, ink.memory]) {
    for (const paper of [ink.paper, '#f5e9d2']) assert.ok(ratio(color,paper)>=4.5, color);
  }
});

const vocalShots = [
  'flight', 'harbour', 'roofs', 'fan', 'train', 'crane', 'postcard', 'balloon', 'porthole',
  'record', 'pinwheel', 'bamboo', 'koi', 'fox', 'snow', 'lanterns', 'theatre', 'planet',
];
const shotAt = (cues, ms) => linebreakShotAt(cues, linebreakAt(cues, ms), ms);

test('Plain LRC rotates all 18 shots by phrase, consistently on a backward seek', () => {
  const lines = Array.from({length: 90}, (_, i) => make('啦啦啦 ' + i, i * 4000));
  const cues = compileLinebreak(lines);
  const shots = cues.filter((cue,i) => i === 0 || cue.shot !== cues[i-1].shot);
  assert.equal(shots.length, 45);
  assert.deepEqual(new Set(shots.slice(0,18).map(c => c.shot)), new Set(vocalShots));
  for (const [i,c] of shots.entries()) {
    assert.equal(c.shotStart, 8000*i);
    assert.equal(cues[2*i+1].shot, c.shot);
    assert.ok(!shots.slice(Math.max(0,i-8),i).some(p => p.shot === c.shot));
  }
  const reloaded = compileLinebreak(lines);
  for (const c of shots.reverse()) {
    const ms = c.shotStart+800;
    assert.equal(shotAt(reloaded,ms).shot, c.shot);
  }
});

test('Linebreak follows landmarks, section entries and call-response pairs without cutting on every quick line', () => {
  assert.equal(compileLinebreak([make('穿过一片竹林',0)])[0].shot,'bamboo');
  assert.equal(compileLinebreak([make('星球',0)])[0].shot,'planet');
  const lines = Array.from({length: 32}, (_,i) => make('词句 ' + i, i * 500));
  const direction = {getLine: i => ({isSectionEntry: i === 9, pairSlot: i === 21 ? 1 : -1})};
  const cues = compileLinebreak(lines,[],direction);
  assert.equal(cues[8].shotStart,0);
  assert.equal(cues[9].shotStart,4500);
  assert.equal(cues[21].shotStart,4500);
  assert.equal(cues[22].shotStart,11000);
});

test('Instrumental shots travel across long rests and hold through short breaths', () => {
  const cues = compileLinebreak([make('海湾',0,2000),make('过了桥',5000,7000),make('下一句',45220,48000)]);
  assert.equal(shotAt(cues,4700).shot,cues[0].shot);
  assert.equal(shotAt(cues,9219).shot,cues[1].shot);
  const shots = [9220,21220,33220].map(ms=>shotAt(cues,ms));
  assert.deepEqual(new Set(shots.map(c=>c.shot)), new Set(['clouds','whale','fireworks']));
  assert.equal(shots[2].shotEnd,45220);
  assert.equal(shotAt(cues,45220).shot,cues[2].shot);
  assert.equal(shotAt([],13000).shot,'whale');
  assert.equal(shotAt([],1000).shot,'clouds');
  const lrc = compileLinebreak([make('这一句很长',0),make('下句',43200)]);
  assert.equal(shotAt(lrc,40000).shot,lrc[0].shot);
});

test('All vocal compositions keep bilingual text and real word windows in the safe area', () => {
  const cue = { ...compileLinebreak(sample)[2], translation:'A street inside a letter', romaji:'bǎ zhěng tiáo jiē' };
  for (const shot of vocalShots) {
    for (const frame of [
      {width:1280,height:720,left:125,right:1155,top:103,bottom:609},
      {width:390,height:800,left:76,right:314,top:107,bottom:651},
      {width:384,height:250,left:38,right:346,top:25,bottom:218},
    ]) {
      const layout = layoutLinebreak(mockContext(),{...cue,shot},null,'press',frame,{fontSize:1.5,showRomaji:true});
      assert.ok(!layout.overflow, shot + ' at ' + frame.width);
      const {scene,rows,all} = layout;
      assert.equal(rows.map(r=>r.text).join(''),cue.text);
      assert.equal(rows[0].ink[0].start,timed[0].start);
      assert.equal(rows.at(-1).ink.at(-1).end,timed.at(-1).end);
      for (const row of all) {
        assert.ok(row.y-row.ascent >= scene.top-.01 && row.y+row.descent <= scene.bottom+1, shot);
        assert.ok(row.x >= scene.left-.01 && row.x+row.width <= scene.right+1, shot);
      }
    }
  }
});
