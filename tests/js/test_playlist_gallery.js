import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPlaylistGalleryItems,
  clampStageIndex,
  collectItemCovers,
  computeCardTilt,
  computeVinylStageSlots,
  countGalleryCategories,
  extractPreviewTracks,
  filterGalleryItems,
  lerpRgb,
  normalizeAuraRgb,
  normalizeGalleryDensity,
  normalizeGalleryFilter,
  normalizeGalleryViewStyle,
  parseCssRgbTuple,
  pickDeterministicRgb,
  rgbTupleToCssVar,
  sampleDominantRgbFromPixels,
  stepStageIndex,
} from '../../web/src/core/playlistGallery.js';
import { computeCoverCropUv } from '../../web/src/services/mvUpscale.js';
import {
  matchesTrackFilter,
  normalizeTrackQuery,
  summarizeSongArtists,
} from '../../web/src/ui/playlistDetailShell.js';

describe('playlistGallery normalization', () => {
  it('normalizes viewStyle, density and filter with safe defaults', () => {
    assert.equal(normalizeGalleryViewStyle('stage'), 'stage');
    assert.equal(normalizeGalleryViewStyle('CLASSIC'), 'classic');
    assert.equal(normalizeGalleryViewStyle('unknown'), 'lattice');
    assert.equal(normalizeGalleryDensity('compact'), 'compact');
    assert.equal(normalizeGalleryDensity('poster'), 'poster');
    assert.equal(normalizeGalleryDensity('invalid'), 'cozy');
    assert.equal(normalizeGalleryFilter('mine'), 'mine');
    assert.equal(normalizeGalleryFilter('cloud'), 'cloud');
    assert.equal(normalizeGalleryFilter('quick'), 'quick');
    assert.equal(normalizeGalleryFilter('bad'), 'all');
  });
});

describe('playlistGallery item aggregation & filtering', () => {
  const items = buildPlaylistGalleryItems({
    playlists: [
      {
        id: 'p1',
        name: '深夜氛围感',
        cover: 'https://img/1.jpg',
        songs: [
          { title: '夜曲', artist: '周杰伦', cover: 'https://img/1.jpg' },
          { title: '晴天', artist: '周杰伦', cover: 'https://img/2.jpg' },
          { title: '七里香', artist: '周杰伦', cover: 'https://img/3.jpg' },
          { title: '稻香', artist: '周杰伦', cover: 'https://img/4.jpg' },
        ],
      },
      { id: 'p2', name: '空歌单', songs: [] },
    ],
    recentList: [{ title: '海阔天空', artist: 'Beyond', cover: 'https://img/r1.jpg' }],
    localSongs: [],
    nowPlayingList: [{ title: '起风了', artist: '买辣椒也用券', cover: 'https://img/n1.jpg' }],
    nowCover: 'https://img/n1.jpg',
    recentCover: 'https://img/r1.jpg',
    selfPlatMetaCache: { qq: true, netease: false, kugou: true },
    selfPlatCardsCache: {
      qq: { cards: [{ key: 'qq-1', name: 'QQ我喜欢', count: 28, cover: 'https://img/q1.jpg' }] },
      netease: { cards: [{ key: 'ne-1', name: '已下线不展示', count: 5 }] },
      kugou: { cards: [{ key: 'kg-1', name: '酷狗收藏', count: 12, cover: 'https://img/k1.jpg' }] },
    },
    selfPlatSongsPreviewCache: {
      'qq:qq-1': [{ name: '反方向的钟', singer: '周杰伦' }],
    },
  });

  it('aggregates custom, online cloud, and quick entries accurately', () => {
    const counts = countGalleryCategories(items);
    assert.deepEqual(counts, { all: 7, mine: 2, cloud: 2, quick: 3 });

    const p1 = items.find((i) => i.id === 'pl:p1');
    assert.ok(p1);
    assert.equal(p1.covers.length, 4);
    assert.equal(p1.previewTracks.length, 3);
    assert.equal(p1.previewTracks[0].title, '夜曲');
    assert.equal(p1.canPlayDirect, true);
    assert.equal(p1.draggable, true);

    const p2 = items.find((i) => i.id === 'pl:p2');
    assert.ok(p2);
    assert.equal(p2.canPlayDirect, false);

    const qq = items.find((i) => i.id === 'cloud:qq:0');
    assert.ok(qq);
    assert.equal(qq.previewTracks.length, 1);
    assert.equal(qq.previewTracks[0].title, '反方向的钟');
  });

  it('filters by category cleanly', () => {
    assert.equal(filterGalleryItems(items, 'all').length, 7);
    assert.equal(filterGalleryItems(items, 'mine').length, 2);
    assert.equal(filterGalleryItems(items, 'cloud').length, 2);
    assert.equal(filterGalleryItems(items, 'quick').length, 3);
  });

  it('deduplicates covers and skips blank tracks', () => {
    const covers = collectItemCovers('a.jpg', [{ cover: 'a.jpg' }, { cover: 'b.jpg' }, { pic: 'c.jpg' }, { cover: 'd.jpg' }, { cover: 'e.jpg' }]);
    assert.deepEqual(covers, ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
    const tracks = extractPreviewTracks([{ title: '' }, { name: 'A', singer: 'S1' }, { song: 'B' }], 3);
    assert.equal(tracks.length, 2);
    assert.equal(tracks[0].title, 'A');
    assert.equal(tracks[1].artist, '未知歌手');
  });
});

describe('playlistGallery 3D tilt & vinyl stage geometry', () => {
  it('computes neutral center tilt and clamped corner tilts', () => {
    const rect = { left: 100, top: 200, width: 200, height: 200 };
    const center = computeCardTilt(200, 300, rect, 8);
    assert.deepEqual(center, { rx: 0, ry: 0, gx: 50, gy: 50 });

    const topRight = computeCardTilt(300, 200, rect, 8);
    assert.equal(topRight.rx, 8);
    assert.equal(topRight.ry, 8);
    assert.equal(topRight.gx, 100);
    assert.equal(topRight.gy, 0);

    const outOfBounds = computeCardTilt(-999, 9999, rect, 7);
    assert.equal(outOfBounds.rx, -7);
    assert.equal(outOfBounds.ry, -7);
  });

  it('computes symmetrical arc slots and culls far items', () => {
    const slots = computeVinylStageSlots(9, 4, 3);
    assert.equal(slots.length, 9);
    assert.equal(slots[4].isCenter, true);
    assert.equal(slots[4].tx, 0);
    assert.equal(slots[4].ry, 0);
    assert.equal(slots[4].zIndex, 30);

    assert.equal(slots[3].visible, true);
    assert.equal(slots[5].visible, true);
    assert.equal(slots[3].tx, -slots[5].tx);
    assert.equal(slots[3].ry, -slots[5].ry);
    assert.equal(slots[3].zIndex, slots[5].zIndex);

    assert.equal(slots[0].visible, false);
    assert.equal(slots[8].visible, false);
  });

  it('clamps and steps stage index safely', () => {
    assert.equal(clampStageIndex(-3, 5), 0);
    assert.equal(clampStageIndex(10, 5), 4);
    assert.equal(clampStageIndex(2, 0), 0);
    assert.equal(stepStageIndex(0, -1, 5), 0);
    assert.equal(stepStageIndex(2, 1, 5), 3);
    assert.equal(stepStageIndex(4, 2, 5), 4);
  });
});

describe('playlistGallery chromatic aura sampling', () => {
  it('picks vibrant pixels and ignores black/white/transparent noise', () => {
    const pixels = new Uint8ClampedArray([
      0, 0, 0, 255,         // near-black ignored
      250, 250, 250, 255,   // near-white ignored
      255, 0, 0, 0,         // transparent ignored
      40, 180, 140, 255,    // vibrant teal
      44, 186, 144, 255,    // vibrant teal
    ]);
    const rgb = sampleDominantRgbFromPixels(pixels);
    assert.ok(rgb);
    assert.ok(rgb[1] > rgb[0] && rgb[2] > rgb[0]);
  });

  it('normalizes dark and over-bright aura colors and formats CSS vars', () => {
    const dark = normalizeAuraRgb(10, 20, 40);
    assert.ok(dark[2] > 40);
    const bright = normalizeAuraRgb(250, 245, 240);
    assert.ok(bright[0] < 240);
    assert.equal(rgbTupleToCssVar(pickDeterministicRgb('Aria')), rgbTupleToCssVar(pickDeterministicRgb('Aria')));
  });
});

describe('playlistDetailShell pure helpers', () => {
  it('summarizes unique primary artists up to 4 entries', () => {
    const summary = summarizeSongArtists([
      { artist: '周杰伦 / 费玉清' },
      { singer: '周杰伦' },
      { artist: '坂本龙一' },
      { artist: 'Bill Evans' },
      { author: 'M83' },
      { artist: 'Kavinsky' },
    ]);
    assert.equal(summary, '周杰伦 · 坂本龙一 · Bill Evans · M83 等');
    assert.equal(summarizeSongArtists([{ artist: '未知歌手' }]), '');
  });

  it('normalizes queries and filters tracks case-insensitively', () => {
    assert.equal(normalizeTrackQuery('  City Pop '), 'city pop');
    assert.equal(matchesTrackFilter('Midnight City', 'M83', 'm83'), true);
    assert.equal(matchesTrackFilter('夜的第七章', '周杰伦', '第七'), true);
    assert.equal(matchesTrackFilter('夜的第七章', '周杰伦', '坂本'), false);
    assert.equal(matchesTrackFilter('Any', 'Artist', ''), true);
  });

  it('interpolates & parses aura RGB smoothly for gallery transitions', () => {
    assert.deepEqual(parseCssRgbTuple('104, 199, 159'), [104, 199, 159]);
    assert.equal(parseCssRgbTuple('invalid'), null);
    assert.deepEqual(lerpRgb([0, 100, 200], [100, 200, 0], 0.5), [50, 150, 100]);
    assert.deepEqual(lerpRgb([10, 20, 30], [200, 210, 220], 0), [10, 20, 30]);
    assert.deepEqual(lerpRgb([10, 20, 30], [200, 210, 220], 1), [200, 210, 220]);
  });

  it('computes centered object-fit: cover UV crop for MV background without stretching', () => {
    // 16:9 MV on 16:9 viewport -> no crop
    const exact = computeCoverCropUv(1920, 1080, 1920, 1080);
    assert.deepEqual(exact, { scaleX: 1, scaleY: 1, offsetX: 0, offsetY: 0 });

    // 21:9 ultrawide MV on 16:9 viewport -> crop X symmetrically, full height
    const wider = computeCoverCropUv(2520, 1080, 1920, 1080);
    assert.equal(wider.scaleY, 1);
    assert.equal(wider.offsetY, 0);
    assert.ok(wider.scaleX > 0.7 && wider.scaleX < 0.8);
    assert.ok(Math.abs(wider.offsetX * 2 + wider.scaleX - 1) < 1e-6);

    // 4:3 MV on 16:9 viewport -> crop Y symmetrically, full width
    const taller = computeCoverCropUv(1440, 1080, 1920, 1080);
    assert.equal(taller.scaleX, 1);
    assert.equal(taller.offsetX, 0);
    assert.ok(Math.abs(taller.scaleY - 0.75) < 1e-6);
    assert.ok(Math.abs(taller.offsetY - 0.125) < 1e-6);

    // 9:16 vertical MV on 16:9 viewport -> crop Y symmetrically
    const vertical = computeCoverCropUv(1080, 1920, 1920, 1080);
    assert.equal(vertical.scaleX, 1);
    assert.ok(vertical.scaleY < 0.35 && vertical.offsetY > 0.32);

    // Invalid dims -> safe identity fallback
    assert.deepEqual(computeCoverCropUv(0, 1080, 1920, 1080), { scaleX: 1, scaleY: 1, offsetX: 0, offsetY: 0 });
  });
});
