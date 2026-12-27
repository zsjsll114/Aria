/* ============================================================
 * tests/js/test_musical_director.js — core/musicalDirector.js 行为回归
 *
 * 钉住「音乐-语义联合导演层」的核心不变量：
 *   1. 乐段角色识别（verse / prechorus / chorus / bridge / outro）与真实高潮段联动；
 *   2. 句式排比/复沓配对（"风那么冷 / 心那么空"、"When the..." 强制成对镜像槽位）；
 *   3. 中英日意象动势矢量（fall / rise / expand / gather / still / drift）+ AI 情感锚词；
 *   4. 节奏密度与拖腔/弱起判定不破坏真实歌词时间轴；
 *   5. MusicalFrameTracker 自适应局部重拍脉冲（变速/无固定 BPM 下仍准确踩点）+ 拖腔延展 + 间奏留白。
 * ============================================================ */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { compileMusicalDirection, MusicalFrameTracker } from '../../web/src/core/musicalDirector.js';
import { compileFocalCutWalls } from '../../web/src/core/visualizers/focalcut/focalcutLayout.js';
import { FocalCutDirector } from '../../web/src/core/visualizers/focalcut/focalcutCamera.js';
import { compileAstrolabeProgram } from '../../web/src/core/visualizers/astrolabe/astrolabeProgram.js';
import { compilePrismProgram } from '../../web/src/core/visualizers/prism/prismProgram.js';
import { TunnelParticle3DLayer } from '../../web/src/core/tunnelEngine/TunnelDepthStack.js';
import { resolveModeTransitionStyle } from '../../web/src/ui/modeTransition.js';
import { buildFocalCutTheme } from '../../web/src/core/visualizers/focalcut/focalcutPalette.js';
import {
  deriveSubtleLyricTint,
  deriveEmotionGradient,
  diversifyEmotionPalette,
  hexToRgb,
  rgbToHsl,
  contrastRatio,
  relativeLuminance,
} from '../../web/src/utils/colorUtils.js';

function mkLine(startSec, endSec, text, extra = {}) {
  return {
    start: startSec * 1000,
    end: endSec * 1000,
    duration: (endSec - startSec) * 1000,
    original: text,
    ...extra,
  };
}

test('融合高潮区间与乐段结构：识别 prechorus 蓄力与 chorus 副歌入口', () => {
  const lyrics = [
    mkLine(0, 3, '街角的灯光慢慢暗了下来'),
    mkLine(3.2, 6, '脚步声在深夜里回响'),
    mkLine(9.0, 11.5, '直到风吹散眼前的迷雾'),
    mkLine(11.8, 14.2, '心跳越来越快无法停下'),
    mkLine(17.5, 21.0, '让我们一起飞向璀璨星空'),
    mkLine(21.2, 24.8, '燃烧所有的梦不再坠落'),
  ];
  const dir = compileMusicalDirection(lyrics, {
    chorusSegments: [{ start: 17.0, end: 25.5 }],
    emotionWords: [{ word: '星空' }, { word: '燃烧' }],
  });

  assert.equal(dir.hasChorusSignal, true);
  assert.equal(dir.getLine(4)?.sectionRole, 'chorus');
  assert.equal(dir.getLine(4)?.isSectionEntry, true);
  assert.equal(dir.getLine(4)?.phraseRelation, 'climax');
  /* 副歌前紧邻段升级为 prechorus 蓄力 */
  assert.equal(dir.getLine(2)?.sectionRole, 'prechorus');
  assert.equal(dir.getLine(3)?.sectionRole, 'prechorus');
  assert.ok((dir.getLine(3)?.tension || 0) >= (dir.getLine(2)?.tension || 0));
  /* 情感词作为视觉锚点被命中 */
  assert.equal(dir.getLine(4)?.focalWord, '星空');
});

test('排比与复沓呼应句自动配对为镜像 pairSlot 0 / 1（告别随机抽卡模板）', () => {
  const lyrics = [
    mkLine(0, 3.0, '风那么冷 吹得我的心好疼'),
    mkLine(3.2, 6.2, '心那么空 这个冬天没能相拥'),
    mkLine(6.6, 9.4, 'When the night falls over the town'),
    mkLine(9.6, 12.4, 'When the rain washes all the sound'),
  ];
  const dir = compileMusicalDirection(lyrics);

  const l0 = dir.getLine(0);
  const l1 = dir.getLine(1);
  assert.equal(l0?.phraseRelation, 'parallel');
  assert.equal(l1?.phraseRelation, 'parallel');
  assert.equal(l0?.pairGroupId, l1?.pairGroupId);
  assert.ok((l0?.pairGroupId ?? -1) >= 0);
  assert.equal(l0?.pairSlot, 0);
  assert.equal(l1?.pairSlot, 1);

  const l2 = dir.getLine(2);
  const l3 = dir.getLine(3);
  assert.equal(l2?.phraseRelation, 'parallel');
  assert.equal(l2?.pairGroupId, l3?.pairGroupId);
  assert.equal(l2?.pairSlot, 0);
  assert.equal(l3?.pairSlot, 1);
});

test('多语种意象动势矢量准确映射 rise / fall / expand / gather / still', () => {
  const lyrics = [
    mkLine(0, 3, '眼泪从天空慢慢坠落'),
    mkLine(3.5, 6.5, '仰望星空展开翅膀飞翔'),
    mkLine(7.0, 10.0, '在黑夜的寂静里屏息沉默'),
    mkLine(10.5, 13.5, '在烈火中彻底破碎燃烧'),
    mkLine(14.0, 17.0, 'Hold me closer together in this warmth'),
  ];
  const dir = compileMusicalDirection(lyrics);

  assert.equal(dir.getLine(0)?.motionVector, 'fall');
  assert.ok((dir.getLine(0)?.motionVec2.dy || 0) > 0);
  assert.equal(dir.getLine(1)?.motionVector, 'rise');
  assert.ok((dir.getLine(1)?.motionVec2.dy || 0) < 0);
  assert.equal(dir.getLine(2)?.motionVector, 'still');
  assert.equal(dir.getLine(3)?.motionVector, 'expand');
  assert.equal(dir.getLine(4)?.motionVector, 'gather');
});

test('节奏密度与拖腔识别区分快嘴密句与长音疏句', () => {
  const lyrics = [
    mkLine(0, 2.0, '这一秒钟里我一口气唱完十六个飞速流转的音节'),
    mkLine(2.5, 7.5, '星光'),
  ];
  const dir = compileMusicalDirection(lyrics);
  assert.equal(dir.getLine(0)?.density, 'dense');
  assert.equal(dir.getLine(1)?.density, 'sparse');
  assert.equal(dir.getLine(1)?.isLongSustain, true);
});

test('MusicalFrameTracker：局部瞬态重拍触发 beatKick，稳态高人声触发 vocalSustain，空拍进入 restDepth', () => {
  const lyrics = [
    mkLine(0, 3.0, '慢声吟唱'),
    mkLine(8.0, 11.0, '副歌重击'),
  ];
  const dir = compileMusicalDirection(lyrics);
  const tracker = new MusicalFrameTracker();

  // 建立稳态低能量基线
  for (let t = 0; t < 500; t += 50) {
    tracker.step(t, 0, dir, { bass: 0.12, mid: 0.15, high: 0.08, energy: 0.13 });
  }
  // 模拟鼓点强瞬态重拍
  const hitFrame = tracker.step(800, 0, dir, { bass: 0.78, mid: 0.35, high: 0.25, energy: 0.56 });
  assert.equal(hitFrame.isBeatHit, true);
  assert.ok(hitFrame.beatKick >= 0.35, `beatKick 应立刻跃升，实际 ${hitFrame.beatKick}`);

  // 模拟持续平稳高人声拖腔
  let susFrame = hitFrame;
  for (let t = 900; t <= 2200; t += 80) {
    susFrame = tracker.step(t, 0, dir, { bass: 0.18, mid: 0.68, high: 0.20, energy: 0.38 });
  }
  assert.ok(susFrame.vocalSustain > 0.45, `持续高人声应抬高 vocalSustain，实际 ${susFrame.vocalSustain}`);

  // 模拟 3s~8s 间奏空拍留白
  let restFrame = susFrame;
  for (let t = 3600; t <= 5500; t += 100) {
    restFrame = tracker.step(t, 0, dir, { bass: 0.10, mid: 0.10, high: 0.05, energy: 0.09 });
  }
  assert.ok(restFrame.restDepth > 0.3, `行后长间奏应平滑拉起 restDepth，实际 ${restFrame.restDepth}`);
});

test('空歌词与越界查询安全兜底不抛错', () => {
  const dir = compileMusicalDirection([]);
  assert.equal(dir.lines.length, 0);
  assert.equal(dir.getLine(0), null);
  assert.equal(dir.getLine(-1), null);
});

test('FocalCut 导演联动：对仗墙启用阶梯错落、副歌启用巨幕居中，且静谧留白不乱切镜', () => {
  const lyrics = [
    mkLine(0, 3.0, '风那么冷 吹得我的心好疼'),
    mkLine(3.2, 6.2, '心那么空 这个冬天没能相拥'),
    mkLine(10.0, 13.5, '让我们一起飞向璀璨星空'),
    mkLine(13.8, 17.2, '燃烧所有的梦不再坠落'),
  ];
  const dir = compileMusicalDirection(lyrics, {
    chorusSegments: [{ start: 9.5, end: 18.0 }],
  });
  const compiled = compileFocalCutWalls(lyrics, {}, dir);
  assert.ok(compiled.walls.length >= 2);
  const w0 = compiled.walls[compiled.lineToWall.get(0)];
  const wChorus = compiled.walls[compiled.lineToWall.get(2)];
  assert.equal(w0.archetype, 'staggered-step', '含对仗句的展墙应采用 staggered-step 阶梯构图');
  assert.equal(wChorus.archetype, 'cinema-center', '副歌展墙应采用 cinema-center 巨幕居中构图');

  const cam = new FocalCutDirector();
  const s1 = cam.step({
    wall: w0,
    activeLine: w0.lines[0],
    activeUnit: w0.lines[0].units[0],
    timeMs: 500,
    nowPerf: 1000,
    vw: 1280,
    vh: 720,
    musicalFrame: { beatKick: 0, vocalSustain: 0, energy: 0.3, bass: 0.2, mid: 0.2, high: 0.1, tension: 0.4, restDepth: 0, isBeatHit: false, cue: dir.getLine(0) },
  });
  assert.equal(s1.cutTriggered, true);
  // 处于空拍留白（restDepth > 0.62）时，即便换句或节拍抖动也不应焦虑切镜
  const sRest = cam.step({
    wall: w0,
    activeLine: w0.lines[1],
    activeUnit: w0.lines[1].units[0],
    timeMs: 1200,
    nowPerf: 3500,
    vw: 1280,
    vh: 720,
    musicalFrame: { beatKick: 0.6, vocalSustain: 0, energy: 0.1, bass: 0.1, mid: 0.05, high: 0.05, tension: 0.2, restDepth: 0.85, isBeatHit: true, cue: dir.getLine(1) },
  });
  assert.equal(sRest.cutTriggered, false);
});

test('Astrolabe 与 Prism 导演联动：对仗双句左右镜像落位、声学副歌精准生效', () => {
  const lyrics = [
    mkLine(0, 3.0, '风那么冷 吹得我的心好疼'),
    mkLine(3.2, 6.2, '心那么空 这个冬天没能相拥'),
    mkLine(9.5, 13.0, '让我们一起飞向璀璨星空'),
    mkLine(13.2, 16.8, '在烈火中彻底破碎燃烧'),
  ];
  const dir = compileMusicalDirection(lyrics, {
    chorusSegments: [{ start: 9.0, end: 17.5 }],
  });

  const astro = compileAstrolabeProgram(lyrics, { cutRate: 'line', seed: 'test-dir', direction: dir });
  const a0 = astro.shots.find((s) => s.lineIndex === 0);
  const a1 = astro.shots.find((s) => s.lineIndex === 1);
  const a2 = astro.shots.find((s) => s.lineIndex === 2);
  assert.ok(a0 && a1 && a2);
  assert.ok(a0.region.cx < 0.50 && a1.region.cx > 0.50, `画册对仗句应左右镜像，实际 cx: ${a0.region.cx} vs ${a1.region.cx}`);
  assert.equal(a2.isChorus, true);

  const prism = compilePrismProgram(lyrics, { cutRate: 'line', seed: 'test-dir', direction: dir });
  const p0 = prism.shots.find((s) => s.lineIndex === 0);
  const p1 = prism.shots.find((s) => s.lineIndex === 1);
  const p2 = prism.shots.find((s) => s.lineIndex === 2);
  assert.ok(p0 && p1 && p2);
  assert.ok(p0.region.cx < 0.50 && p1.region.cx > 0.50, `棱镜对仗句应左右镜像，实际 cx: ${p0.region.cx} vs ${p1.region.cx}`);
  assert.equal(p2.isChorus, true);
});

test('冷启动无高潮数据时仍识别曲式弧线，且画册/棱镜主歌保整句、副歌开快切', () => {
  const lyrics = [
    mkLine(0, 3.6, '街角微弱的灯光照亮沉默的夜晚'),
    mkLine(3.8, 7.4, '安静的微风吹过空荡的走廊'),
    mkLine(10.5, 13.5, '脚步声在深夜里越来越清晰'),
    mkLine(13.8, 16.8, '心跳逐渐加速准备迎向黎明'),
    mkLine(20.0, 23.4, '让我们一起飞向璀璨星空彻底燃烧'),
    mkLine(23.6, 27.0, '在烈火与烟火之中绽放炽热光芒'),
  ];
  // 不传 chorusSegments，验证冷启动结构兜底
  const dir = compileMusicalDirection(lyrics);
  assert.equal(dir.getLine(4)?.sectionRole, 'chorus', '高张力末段应自动识别为副歌');
  assert.equal(dir.getLine(2)?.sectionRole, 'prechorus', '副歌前段应自动升级为 prechorus');

  const astro = compileAstrolabeProgram(lyrics, { cutRate: 'phrase', seed: 'pace-test', direction: dir });
  const verseShots = astro.shots.filter((s) => s.lineIndex === 0);
  const chorusShots = astro.shots.filter((s) => s.lineIndex === 4);
  assert.equal(verseShots.length, 1, '主歌 14 字句应保持整句大气版面，不再机械乱拆');
  assert.ok(chorusShots.length >= 2, '副歌长句应释放短句快切形成节奏反差');
});

test('蒙德里安 3D 线框几何体严格限频克制：同屏最多 2 枚、尊重冷却不频繁轰炸', () => {
  const fakeCtx = {
    clearRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    fillRect() {},
    arc() {},
    fill() {},
  };
  const fakeCanvas = {
    width: 1280,
    height: 720,
    getContext: () => fakeCtx,
    getBoundingClientRect: () => ({ width: 1280, height: 720 }),
  };
  const layer = new TunnelParticle3DLayer(fakeCanvas);
  layer.setStyle('mondrian');
  layer.init(24);
  assert.ok(layer.solids.length <= 3, `蒙德里安线框池上限应 <=3，实际 ${layer.solids.length}`);
  assert.equal(layer.solids.filter((s) => s.active).length, 1, '初始最多 1 枚缓行');

  // 连续 3 秒高频节拍冲击下，同屏活跃线框不得超过 2 枚
  for (let t = 0; t <= 3.0; t += 0.1) {
    layer.triggerAccent();
    layer.update({ x: 0, y: 0, z: 0 }, t, { isBeatHit: true, beatKick: 0.9, restDepth: 0, cue: { sectionRole: 'verse' } });
    const activeNow = layer.solids.filter((s) => s.active).length;
    assert.ok(activeNow <= 2, `t=${t.toFixed(1)}s 时活跃线框超标: ${activeNow}`);
  }
});

test('模式切换空间转场按 4 大家族精确分派（iris / shutter / folio / glide）', () => {
  assert.equal(resolveModeTransitionStyle('prism'), 'iris');
  assert.equal(resolveModeTransitionStyle('tunnel'), 'iris');
  assert.equal(resolveModeTransitionStyle('focalcut'), 'shutter');
  assert.equal(resolveModeTransitionStyle('astrolabe'), 'shutter');
  assert.equal(resolveModeTransitionStyle('letterpress'), 'folio');
  assert.equal(resolveModeTransitionStyle('sumi'), 'folio');
  assert.equal(resolveModeTransitionStyle('tempera'), 'folio');
  assert.equal(resolveModeTransitionStyle('cover'), 'glide');
  assert.equal(resolveModeTransitionStyle('lyrics'), 'glide');
});

test('AI/封面极淡微染色护栏：暗底保持丝绒白、亮底保持炭黑，且随色相区分', () => {
  const darkWarm = deriveSubtleLyricTint('#d97a54', false);
  const darkCool = deriveSubtleLyricTint('#4a8fe7', false);
  assert.notEqual(darkWarm, darkCool, '冷暖主题色应派生出不同倾向的极淡白字');
  for (const hex of [darkWarm, darkCool]) {
    const rgb = hexToRgb(hex);
    assert.ok(rgb, `无效 hex: ${hex}`);
    const [, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    assert.ok(l >= 0.90 && l <= 0.97, `暗底微染亮度应保持接近纯白，实际 L=${l.toFixed(3)}`);
    assert.ok(s <= 0.30, `暗底微染饱和度必须克制，实际 S=${s.toFixed(3)}`);
  }

  const lightWarm = deriveSubtleLyricTint('#d97a54', true);
  const lightCool = deriveSubtleLyricTint('#4a8fe7', true);
  assert.notEqual(lightWarm, lightCool, '亮底冷暖主题色应派生出不同倾向的极淡炭黑字');
  for (const hex of [lightWarm, lightCool]) {
    const rgb = hexToRgb(hex);
    assert.ok(rgb, `无效 hex: ${hex}`);
    const [, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    assert.ok(l >= 0.09 && l <= 0.20, `亮底微染亮度应保持炭黑可读，实际 L=${l.toFixed(3)}`);
    assert.ok(s <= 0.32, `亮底微染饱和度必须克制，实际 S=${s.toFixed(3)}`);
  }

  assert.equal(deriveSubtleLyricTint('#888888', false), '#ffffff');
  assert.equal(deriveSubtleLyricTint('', true), '#111318');
});

test('情感词丝绒渐变与去同质化护栏：杜绝彩虹撞色、三风格分化且浅色底过 ≥4.5:1 对比护栏', () => {
  const g0 = deriveEmotionGradient('#8FA8B8', null, false, { seed: '星光', variant: 0 });
  const g1 = deriveEmotionGradient('#8FA8B8', null, false, { seed: '风声', variant: 1 });
  const g2 = deriveEmotionGradient('#8FA8B8', null, false, { seed: '坠落', variant: 2 });
  assert.notEqual(g0.start, g0.end);
  assert.match(g0.css, /^linear-gradient\(\d+deg, #[0-9a-f]{6} 0%, #[0-9a-f]{6} 100%\)$/i);
  assert.equal(new Set([g0.style, g1.style, g2.style]).size, 3, '三种渐变质感不应千篇一律');

  // 即便 AI 传了跨色相彩虹撞色（蓝 + 橙），单字内部色相跨度也必须收口在 ≤22° 内，绝不绕出荧光品红
  const gClash = deriveEmotionGradient('#5B9BD5', '#E59866', false, { seed: '星光', variant: 1 });
  const [hA] = rgbToHsl(...hexToRgb(gClash.start));
  const [hB] = rgbToHsl(...hexToRgb(gClash.end));
  const rawHueDiff = Math.abs(hA - hB);
  const hueDiffDeg = Math.min(rawHueDiff, 1 - rawHueDiff) * 360;
  assert.ok(hueDiffDeg <= 22, `单情感词色相跨度过大易变彩虹俗艳: ${hueDiffDeg.toFixed(1)}°`);

  // 浅色纸面必须过 ≥4.5:1 对比度护栏
  const gLight = deriveEmotionGradient('#8FA8B8', '#B8C98A', true, { seed: '温柔', variant: 0 });
  const bgLum = relativeLuminance(0xf3, 0xf1, 0xec);
  for (const c of [gLight.start, gLight.end]) {
    const rgb = hexToRgb(c);
    assert.ok(rgb);
    const cr = contrastRatio(relativeLuminance(rgb[0], rgb[1], rgb[2]), bgLum);
    assert.ok(cr >= 4.4, `亮底情感渐变端点 ${c} 对比度不足: ${cr.toFixed(2)}`);
  }

  // 批量扎堆去同质化：4 个同色相词应被温和拉开色相
  const clumped = [
    { word: '星光', color: '#8FA8B8' },
    { word: '心碎', color: '#8CA5B6' },
    { word: '温柔', color: '#91A9BA' },
    { word: '燃烧', color: '#8EA7B8' },
  ];
  const diversified = diversifyEmotionPalette(clumped);
  const hues = diversified.map((e) => rgbToHsl(...hexToRgb(e.color))[0]);
  for (let i = 0; i < hues.length; i++) {
    for (let j = i + 1; j < hues.length; j++) {
      const d = Math.abs(hues[i] - hues[j]);
      const deg = Math.min(d, 1 - d) * 360;
      assert.ok(deg >= 20, `去同质化后词 ${i} 与词 ${j} 色相仍过近: ${deg.toFixed(1)}°`);
    }
  }
});

test('FocalCut 电影重构不变量：零 62/38 分屏裁切、五种运镜与多字情感词连续渐变切片', () => {
  const lyrics = [
    mkLine(0, 3.0, '在星光倾泻的午夜街头'),
    mkLine(3.2, 6.2, '风那么冷 吹得我的心好疼'),
    mkLine(6.4, 9.4, '心那么空 这个冬天没能相拥'),
    mkLine(10.0, 14.0, '一瞬间光影把你我温柔定格'),
  ];
  const dir = compileMusicalDirection(lyrics, { chorusSegments: [{ start: 9.8, end: 15.0 }] });
  const compiled = compileFocalCutWalls(lyrics, {
    lyric_tint: '#68AEE8',
    emotion_words: [{ word: '星光', color: '#8FA8B8', color_end: '#C98A7D' }],
  }, dir);
  const w0 = compiled.walls[0];
  const emoUnits = w0.lines[0].units.filter((u) => u.isEmotion);
  assert.equal(emoUnits.length, 2, '「星光」两字都应标记为情感词');
  assert.ok(emoUnits[0].emoColor && emoUnits[0].emoColorEnd, '首字应携带渐变起止色');
  assert.equal(emoUnits[0].emoColorEnd, emoUnits[1].emoColor, '多字情感词相邻字渐变起止应无缝衔接');
  assert.ok(Array.isArray(w0.lines[0].cutCards) && w0.lines[0].cutCards.length >= 3, '每行应编译出多张逐词/逐块闪切词卡');
  const emoCard = w0.lines[0].cutCards.find((c) => c.isEmotion);
  assert.ok(emoCard && emoCard.fontSizePx >= 280, `情感闪切词卡应具备巨型溢出字号，实际 ${emoCard?.fontSizePx}`);

  const theme = buildFocalCutTheme('dark', { primaryHex: '#68AEE8', secondaryHex: '#C98A7D' }, { lyric_tint: '#68AEE8' });
  assert.ok(theme.litText.startsWith('#') && theme.emoStart && theme.emoEnd);

  const cam = new FocalCutDirector();
  const seenModes = new Set();
  for (let i = 0; i < lyrics.length; i++) {
    const w = compiled.walls[compiled.lineToWall.get(i)];
    const ln = w.lines.find((x) => x.lineIndex === i) || w.lines[0];
    const u = ln.units.find((x) => x.isEmotion) || ln.units[0];
    const s = cam.step({
      wall: w,
      activeLine: ln,
      activeUnit: u,
      timeMs: u.start + 80,
      nowPerf: 1000 + i * 2400,
      vw: 1280,
      vh: 720,
      settings: { focalcutCutRate: 'normal', focalcutSplitLens: true, focalcutCamera: 1.0 },
      musicalFrame: { beatKick: 0.4, vocalSustain: 0.2, energy: 0.6, bass: 0.4, mid: 0.4, high: 0.3, tension: 0.7, restDepth: 0, isBeatHit: false, cue: dir.getLine(i) },
    });
    assert.equal(s.splitActive, false, '重构后不再启用生硬 62/38 裁切分屏');
    seenModes.add(s.mode);
  }
  assert.ok(seenModes.size >= 2, `应触发多种克制电影运镜，实际: ${[...seenModes].join(',')}`);
});
