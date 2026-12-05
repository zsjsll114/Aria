/* ============================================================
 * core/playlistGallery.js — Aria 创意歌单画廊核心逻辑与氛围取色引擎
 *
 * 原创视觉隐喻「Aria 声景画廊 (Soundscape Folio)」：
 *  - 三视图自由切换：光影晶格 (lattice) / 唱片展台 (stage) / 经典宫格 (classic)
 *  - 三档封面密度：紧凑 (compact) / 舒适 (cozy) / 大海报 (poster)
 *  - 统一数据源聚合：自建歌单 + 已同步云端歌单 + 快捷入口（队列/历史/本地）
 *  - 纯函数 3D 指针倾斜与弧形唱片架几何计算（易于单测、零 DOM 强耦合）
 *  - 轻量离屏 Canvas 封面主色采样 + LRU 缓存（跨域失败安全回退，零报错）
 * ============================================================ */

export const PLAYLIST_VIEW_STYLES = /** @type {const} */ (['lattice', 'stage', 'classic']);
export const PLAYLIST_DENSITIES = /** @type {const} */ (['compact', 'cozy', 'poster']);
export const PLAYLIST_FILTERS = /** @type {const} */ (['all', 'mine', 'cloud', 'quick']);

const PREFS_STORAGE_KEY = 'aria_pl_gallery_prefs_v1';

/** @typedef {'lattice'|'stage'|'classic'} GalleryViewStyle */
/** @typedef {'compact'|'cozy'|'poster'} GalleryDensity */
/** @typedef {'all'|'mine'|'cloud'|'quick'} GalleryFilter */
/** @typedef {[number, number, number]} RgbTuple */

/**
 * @typedef {Object} PreviewTrack
 * @property {string} title
 * @property {string} artist
 * @property {string} cover
 * @property {number} trackIndex
 * @property {any} songRef
 */

/**
 * @typedef {Object} GalleryItem
 * @property {string} id
 * @property {'custom'|'cloud'|'quick'} kind
 * @property {'mine'|'cloud'|'quick'} category
 * @property {string} title
 * @property {string} subtitle
 * @property {string} badge
 * @property {string} badgeTone
 * @property {number} count
 * @property {string} cover
 * @property {string[]} covers
 * @property {RgbTuple} fallbackRgb
 * @property {boolean} draggable
 * @property {boolean} canDelete
 * @property {boolean} canPlayDirect
 * @property {string} pid
 * @property {string} src
 * @property {number} cloudIdx
 * @property {any} cloudCard
 * @property {string} quickKind
 * @property {PreviewTrack[]} previewTracks
 */

/** @type {RgbTuple[]} */
const HARMONIC_PALETTE = [
  [104, 199, 159],
  [92, 184, 228],
  [234, 152, 108],
  [216, 132, 174],
  [136, 166, 236],
  [184, 198, 108],
  [224, 178, 96],
  [120, 206, 204],
];

/** @type {Record<string, RgbTuple>} */
const SOURCE_FALLBACK_RGB = {
  qq: [47, 200, 135],
  netease: [223, 76, 84],
  kugou: [42, 168, 236],
  now: [104, 199, 159],
  recent: [132, 168, 236],
  local: [224, 174, 104],
};

/**
 * 规范化视图模式
 * @param {any} value
 * @returns {GalleryViewStyle}
 */
export function normalizeGalleryViewStyle(value) {
  const s = String(value || '').trim().toLowerCase();
  if (s === 'stage' || s === 'classic' || s === 'lattice') return s;
  return 'lattice';
}

/**
 * 规范化海报密度
 * @param {any} value
 * @returns {GalleryDensity}
 */
export function normalizeGalleryDensity(value) {
  const s = String(value || '').trim().toLowerCase();
  if (s === 'compact' || s === 'poster' || s === 'cozy') return s;
  return 'cozy';
}

/**
 * 规范化来源筛选
 * @param {any} value
 * @returns {GalleryFilter}
 */
export function normalizeGalleryFilter(value) {
  const s = String(value || '').trim().toLowerCase();
  if (s === 'mine' || s === 'cloud' || s === 'quick' || s === 'all') return s;
  return 'all';
}

/**
 * 读取持久化的歌单画廊偏好
 * @returns {{ viewStyle: GalleryViewStyle, density: GalleryDensity, filter: GalleryFilter }}
 */
export function loadGalleryPrefs() {
  /** @type {any} */
  let raw = null;
  try {
    if (typeof localStorage !== 'undefined') {
      const text = localStorage.getItem(PREFS_STORAGE_KEY);
      if (text) raw = JSON.parse(text);
    }
  } catch { /* 隐私模式或解析失败时回退默认值 */ }
  const iface = (typeof globalThis !== 'undefined' && /** @type {any} */ (globalThis).appSettings?.interface) || null;
  return {
    viewStyle: normalizeGalleryViewStyle(raw?.viewStyle ?? iface?.playlistViewStyle ?? 'lattice'),
    density: normalizeGalleryDensity(raw?.density ?? iface?.playlistDensity ?? 'cozy'),
    filter: normalizeGalleryFilter(raw?.filter ?? 'all'),
  };
}

/**
 * 保存歌单画廊偏好（localStorage + appSettings.interface 同步）
 * @param {{ viewStyle?: GalleryViewStyle, density?: GalleryDensity, filter?: GalleryFilter }} patch
 * @returns {{ viewStyle: GalleryViewStyle, density: GalleryDensity, filter: GalleryFilter }}
 */
export function saveGalleryPrefs(patch) {
  const prev = loadGalleryPrefs();
  const next = {
    viewStyle: patch.viewStyle !== undefined ? normalizeGalleryViewStyle(patch.viewStyle) : prev.viewStyle,
    density: patch.density !== undefined ? normalizeGalleryDensity(patch.density) : prev.density,
    filter: patch.filter !== undefined ? normalizeGalleryFilter(patch.filter) : prev.filter,
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
    }
  } catch { /* 隐私模式忽略写失败 */ }
  try {
    const g = /** @type {any} */ (globalThis);
    if (g.appSettings && g.appSettings.interface) {
      g.appSettings.interface.playlistViewStyle = next.viewStyle;
      g.appSettings.interface.playlistDensity = next.density;
    }
  } catch { /* 非运行时环境忽略 */ }
  return next;
}

/**
 * 根据字符串确定性取柔和氛围色
 * @param {string} seed
 * @returns {RgbTuple}
 */
export function pickDeterministicRgb(seed) {
  const str = String(seed || 'aria');
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const idx = Math.abs(h) % HARMONIC_PALETTE.length;
  return HARMONIC_PALETTE[idx] || [104, 199, 159];
}

/**
 * 从歌曲列表中提取最多 limit 条速览曲目
 * @param {any[]} songs
 * @param {number} [limit=3]
 * @returns {PreviewTrack[]}
 */
export function extractPreviewTracks(songs, limit = 3) {
  if (!Array.isArray(songs) || !songs.length) return [];
  /** @type {PreviewTrack[]} */
  const out = [];
  for (let i = 0; i < songs.length && out.length < limit; i++) {
    const s = songs[i];
    if (!s || typeof s !== 'object') continue;
    const title = String(s.title || s.name || s.song || '').trim();
    if (!title) continue;
    const artist = String(s.artist || s.singer || s.author || '未知歌手').trim();
    const cover = String(s.cover || s.pic || '').trim();
    out.push({ title, artist, cover, trackIndex: i, songRef: s });
  }
  return out;
}

/**
 * 收集歌单的去重封面 URL（最多 4 张，用于四宫格或封套叠层）
 * @param {string} primaryCover
 * @param {any[]} songs
 * @returns {string[]}
 */
export function collectItemCovers(primaryCover, songs) {
  /** @type {string[]} */
  const seen = [];
  const add = (/** @type {any} */ u) => {
    const s = String(u || '').trim();
    if (s && !seen.includes(s) && seen.length < 4) seen.push(s);
  };
  add(primaryCover);
  if (Array.isArray(songs)) {
    for (let i = 0; i < songs.length && seen.length < 4; i++) {
      const s = songs[i];
      if (s && typeof s === 'object') add(s.cover || s.pic);
    }
  }
  return seen;
}

/**
 * 聚合自建歌单、已同步云端歌单与快捷入口为统一的画廊条目列表
 * @param {{
 *   playlists?: any[],
 *   recentList?: any[],
 *   localSongs?: any[],
 *   nowPlayingList?: any[],
 *   nowCover?: string,
 *   recentCover?: string,
 *   localCover?: string,
 *   selfPlatMetaCache?: Record<string, boolean>|null,
 *   selfPlatCardsCache?: Record<string, { cards?: any[] }>|null,
 *   selfPlatSongsPreviewCache?: Record<string, any[]>|null,
 *   selfPlatUi?: Record<string, { name?: string, icon?: string }>|null,
 * }} input
 * @returns {GalleryItem[]}
 */
export function buildPlaylistGalleryItems(input) {
  const playlists = Array.isArray(input?.playlists) ? input.playlists : [];
  const recentList = Array.isArray(input?.recentList) ? input.recentList : [];
  const localSongs = Array.isArray(input?.localSongs) ? input.localSongs : [];
  const nowPlayingList = Array.isArray(input?.nowPlayingList) ? input.nowPlayingList : [];
  const pm = input?.selfPlatMetaCache || {};
  const cardsCache = input?.selfPlatCardsCache || {};
  const cloudSongsCache = input?.selfPlatSongsPreviewCache || {};
  const uiMap = input?.selfPlatUi || {
    qq: { name: 'QQ音乐' },
    netease: { name: '网易云音乐' },
    kugou: { name: '酷狗音乐' },
  };

  /** @type {GalleryItem[]} */
  const items = [];

  /* 1. 自建歌单（核心主角，置前，支持拖拽排序与一键播放） */
  for (let i = 0; i < playlists.length; i++) {
    const pl = playlists[i];
    if (!pl || !pl.id) continue;
    const songs = Array.isArray(pl.songs) ? pl.songs : [];
    const covers = collectItemCovers(pl.cover || '', songs);
    items.push({
      id: `pl:${pl.id}`,
      kind: 'custom',
      category: 'mine',
      title: String(pl.name || '未命名歌单'),
      subtitle: `${songs.length} 首歌曲`,
      badge: '自建歌单',
      badgeTone: 'mine',
      count: songs.length,
      cover: covers[0] || '',
      covers,
      fallbackRgb: pickDeterministicRgb(pl.name || pl.id),
      draggable: true,
      canDelete: true,
      canPlayDirect: songs.length > 0,
      pid: String(pl.id),
      src: '',
      cloudIdx: -1,
      cloudCard: null,
      quickKind: '',
      previewTracks: extractPreviewTracks(songs, 3),
    });
  }

  /* 2. 已同步云端歌单 */
  const platOrder = ['qq', 'netease', 'kugou'];
  for (const src of platOrder) {
    if (pm[src] === false) continue;
    const cached = cardsCache[src];
    const cards = cached && Array.isArray(cached.cards) ? cached.cards : [];
    const platName = uiMap[src]?.name || src;
    cards.slice(0, 8).forEach((card, idx) => {
      if (!card) return;
      const cov = String(card.cover || '').trim();
      const cnt = Number(card.count || 0);
      const cacheKey = `${src}:${card.key || idx}`;
      const cachedTracks = Array.isArray(cloudSongsCache[cacheKey]) ? cloudSongsCache[cacheKey] : [];
      items.push({
        id: `cloud:${src}:${idx}`,
        kind: 'cloud',
        category: 'cloud',
        title: String(card.name || '未命名歌单'),
        subtitle: cnt > 0 ? `${platName} · ${cnt} 首` : platName,
        badge: platName,
        badgeTone: src,
        count: cnt,
        cover: cov,
        covers: cov ? [cov] : [],
        fallbackRgb: SOURCE_FALLBACK_RGB[src] || pickDeterministicRgb(card.name || src),
        draggable: false,
        canDelete: false,
        canPlayDirect: true,
        pid: '',
        src,
        cloudIdx: idx,
        cloudCard: card,
        quickKind: '',
        previewTracks: extractPreviewTracks(cachedTracks, 3),
      });
    });
  }

  /* 3. 快捷入口（当前播放 / 历史播放 / 本地音乐） */
  const nowCovers = collectItemCovers(input?.nowCover || '', nowPlayingList);
  items.push({
    id: 'quick:now',
    kind: 'quick',
    category: 'quick',
    title: '当前播放',
    subtitle: nowPlayingList.length > 0 ? `${nowPlayingList.length} 首待播曲目` : '队列为空',
    badge: '播放队列',
    badgeTone: 'quick',
    count: nowPlayingList.length,
    cover: nowCovers[0] || '',
    covers: nowCovers,
    fallbackRgb: SOURCE_FALLBACK_RGB.now ?? [104, 199, 159],
    draggable: false,
    canDelete: false,
    canPlayDirect: nowPlayingList.length > 0,
    pid: '__now_playing__',
    src: '',
    cloudIdx: -1,
    cloudCard: null,
    quickKind: 'now',
    previewTracks: extractPreviewTracks(nowPlayingList, 3),
  });

  const recentCovers = collectItemCovers(input?.recentCover || '', recentList);
  items.push({
    id: 'quick:recent',
    kind: 'quick',
    category: 'quick',
    title: '历史播放',
    subtitle: recentList.length > 0 ? `${recentList.length} 首最近收听` : '暂无播放记录',
    badge: '近期常听',
    badgeTone: 'quick',
    count: recentList.length,
    cover: recentCovers[0] || '',
    covers: recentCovers,
    fallbackRgb: SOURCE_FALLBACK_RGB.recent ?? [132, 168, 236],
    draggable: false,
    canDelete: false,
    canPlayDirect: recentList.length > 0,
    pid: '__recent__',
    src: '',
    cloudIdx: -1,
    cloudCard: null,
    quickKind: 'recent',
    previewTracks: extractPreviewTracks(recentList, 3),
  });

  const localCovers = collectItemCovers(input?.localCover || '', localSongs);
  items.push({
    id: 'quick:local',
    kind: 'quick',
    category: 'quick',
    title: '本地音乐',
    subtitle: localSongs.length > 0 ? `${localSongs.length} 首结构化单曲` : '点击上传本地音频',
    badge: 'E-LRC',
    badgeTone: 'local',
    count: localSongs.length,
    cover: localCovers[0] || '',
    covers: localCovers,
    fallbackRgb: SOURCE_FALLBACK_RGB.local ?? [224, 174, 104],
    draggable: false,
    canDelete: false,
    canPlayDirect: localSongs.length > 0,
    pid: '__local_music__',
    src: '',
    cloudIdx: -1,
    cloudCard: null,
    quickKind: 'local',
    previewTracks: extractPreviewTracks(localSongs, 3),
  });

  return items;
}

/**
 * 统计各分类条目数量
 * @param {GalleryItem[]} items
 * @returns {{ all: number, mine: number, cloud: number, quick: number }}
 */
export function countGalleryCategories(items) {
  const counts = { all: 0, mine: 0, cloud: 0, quick: 0 };
  if (!Array.isArray(items)) return counts;
  for (const item of items) {
    if (!item) continue;
    counts.all += 1;
    if (item.category === 'mine') counts.mine += 1;
    else if (item.category === 'cloud') counts.cloud += 1;
    else if (item.category === 'quick') counts.quick += 1;
  }
  return counts;
}

/**
 * 按来源筛选画廊条目
 * @param {GalleryItem[]} items
 * @param {GalleryFilter} filter
 * @returns {GalleryItem[]}
 */
export function filterGalleryItems(items, filter) {
  if (!Array.isArray(items)) return [];
  const f = normalizeGalleryFilter(filter);
  if (f === 'all') return items.slice();
  return items.filter((item) => item && item.category === f);
}

/**
 * 计算单张卡片在指针下的 3D 倾斜角与高光落点
 * @param {number} clientX
 * @param {number} clientY
 * @param {{ left: number, top: number, width: number, height: number }} rect
 * @param {number} [maxDeg=7.5]
 * @returns {{ rx: number, ry: number, gx: number, gy: number }}
 */
export function computeCardTilt(clientX, clientY, rect, maxDeg = 7.5) {
  const w = Math.max(1, Number(rect?.width) || 1);
  const h = Math.max(1, Number(rect?.height) || 1);
  const nx = Math.max(0, Math.min(1, (clientX - (Number(rect?.left) || 0)) / w));
  const ny = Math.max(0, Math.min(1, (clientY - (Number(rect?.top) || 0)) / h));
  const dx = (nx - 0.5) * 2; // -1 .. 1
  const dy = (ny - 0.5) * 2; // -1 .. 1
  const rx = Number((-dy * maxDeg).toFixed(2));
  const ry = Number((dx * maxDeg).toFixed(2));
  const gx = Number((nx * 100).toFixed(1));
  const gy = Number((ny * 100).toFixed(1));
  return { rx, ry, gx, gy };
}

/**
 * 将展台焦点索引钳位在有效范围内
 * @param {number} index
 * @param {number} count
 * @returns {number}
 */
export function clampStageIndex(index, count) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (n <= 0) return 0;
  const i = Math.floor(Number(index) || 0);
  return Math.max(0, Math.min(n - 1, i));
}

/**
 * 步进切换展台焦点索引
 * @param {number} current
 * @param {number} delta
 * @param {number} count
 * @returns {number}
 */
export function stepStageIndex(current, delta, count) {
  return clampStageIndex((Number(current) || 0) + (Number(delta) || 0), count);
}

/**
 * @typedef {Object} VinylStageSlot
 * @property {number} index
 * @property {number} offset
 * @property {boolean} visible
 * @property {boolean} isCenter
 * @property {number} tx
 * @property {number} tz
 * @property {number} ry
 * @property {number} scale
 * @property {number} opacity
 * @property {number} zIndex
 */

/**
 * 计算 Aria 弧形 3D 唱片展台（Arc Vinyl Stage）的每个槽位空间几何
 * @param {number} count
 * @param {number} activeIndex
 * @param {number} [maxVisibleSide=3]
 * @returns {VinylStageSlot[]}
 */
export function computeVinylStageSlots(count, activeIndex, maxVisibleSide = 3) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (n === 0) return [];
  const center = clampStageIndex(activeIndex, n);
  const sideCap = Math.max(1, Math.floor(Number(maxVisibleSide) || 3));
  /** @type {VinylStageSlot[]} */
  const slots = [];
  for (let i = 0; i < n; i++) {
    const offset = i - center;
    const abs = Math.abs(offset);
    if (abs > sideCap) {
      slots.push({
        index: i,
        offset,
        visible: false,
        isCenter: false,
        tx: offset > 0 ? 520 : -520,
        tz: -260,
        ry: offset > 0 ? -48 : 48,
        scale: 0.62,
        opacity: 0,
        zIndex: 1,
      });
      continue;
    }
    if (offset === 0) {
      slots.push({
        index: i,
        offset: 0,
        visible: true,
        isCenter: true,
        tx: 0,
        tz: 64,
        ry: 0,
        scale: 1,
        opacity: 1,
        zIndex: 30,
      });
      continue;
    }
    const sign = offset > 0 ? 1 : -1;
    /* 递减弧面步距：去除黑胶占位后首步更紧凑，侧翼卡片呈弧形展台层叠 */
    const dist = abs === 1 ? 204 : (204 + (abs - 1) * 112);
    const tx = sign * dist;
    const tz = -(44 + abs * 42);
    const ry = -sign * Math.min(44, 24 + abs * 8);
    const scale = Number(Math.max(0.68, 1 - abs * 0.11).toFixed(3));
    const opacity = Number(Math.max(0.28, 1 - abs * 0.22).toFixed(3));
    slots.push({
      index: i,
      offset,
      visible: true,
      isCenter: false,
      tx,
      tz,
      ry,
      scale,
      opacity,
      zIndex: 30 - abs,
    });
  }
  return slots;
}

/* ==================== 轻量离屏封面氛围主色采样 + LRU 缓存 ==================== */

const AURA_CACHE_LIMIT = 96;
/** @type {Map<string, RgbTuple>} */
const _auraColorCache = new Map();
/** @type {Map<string, Promise<RgbTuple>>} */
const _auraInFlight = new Map();

/**
 * 归一化 RGB 元组为高质感、不过曝不过暗的氛围光晕色
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {RgbTuple}
 */
export function normalizeAuraRgb(r, g, b) {
  const cr = Math.max(0, Math.min(255, Number(r) || 0));
  const cg = Math.max(0, Math.min(255, Number(g) || 0));
  const cb = Math.max(0, Math.min(255, Number(b) || 0));
  const max = Math.max(cr, cg, cb);
  const min = Math.min(cr, cg, cb);
  const lum = (max + min) / 510;
  let sr = cr;
  let sg = cg;
  let sb = cb;
  /* 过暗提亮，过白压回柔和中明度，确保氛围层在暗/亮双主题均有色彩辨识度 */
  if (lum < 0.26 && max > 0) {
    const boost = 0.34 / Math.max(0.08, lum);
    sr = Math.min(230, sr * boost);
    sg = Math.min(230, sg * boost);
    sb = Math.min(230, sb * boost);
  } else if (lum > 0.82) {
    const damp = 0.72 / lum;
    sr = Math.max(40, sr * damp);
    sg = Math.max(40, sg * damp);
    sb = Math.max(40, sb * damp);
  }
  return [Math.round(sr), Math.round(sg), Math.round(sb)];
}

/**
 * 从 RGBA 像素数组采样高饱和主色（纯函数，便于单测）
 * @param {Uint8ClampedArray|number[]} pixels
 * @returns {RgbTuple|null}
 */
export function sampleDominantRgbFromPixels(pixels) {
  if (!pixels || pixels.length < 4) return null;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let totalWeight = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const a = pixels[i + 3] ?? 0;
    if (a < 128) continue;
    const r = pixels[i] ?? 0;
    const g = pixels[i + 1] ?? 0;
    const b = pixels[i + 2] ?? 0;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (max < 22 || min > 242) continue;
    const sat = max > 0 ? (max - min) / max : 0;
    const lum = (max + min) / 510;
    const midScore = 1 - Math.abs(lum - 0.52) * 1.4;
    const weight = (0.18 + sat * sat * 2.6) * Math.max(0.12, midScore);
    sumR += r * weight;
    sumG += g * weight;
    sumB += b * weight;
    totalWeight += weight;
  }
  if (totalWeight <= 0.001) return null;
  return normalizeAuraRgb(sumR / totalWeight, sumG / totalWeight, sumB / totalWeight);
}

/**
 * 写入 LRU 缓存
 * @param {string} key
 * @param {RgbTuple} rgb
 */
function putAuraCache(key, rgb) {
  if (!key) return;
  if (_auraColorCache.has(key)) _auraColorCache.delete(key);
  _auraColorCache.set(key, rgb);
  if (_auraColorCache.size > AURA_CACHE_LIMIT) {
    const oldest = _auraColorCache.keys().next().value;
    if (oldest !== undefined) _auraColorCache.delete(oldest);
  }
}

/**
 * 异步提取封面主色（优先缓存；先直读已完成图片，跨域受限时走本机 /proxy 同源采样，失败静默回退）
 * @param {string} coverUrl
 * @param {RgbTuple} fallbackRgb
 * @param {HTMLImageElement|null} [imgEl=null]
 * @returns {Promise<RgbTuple>}
 */
export async function resolveCoverAuraRgb(coverUrl, fallbackRgb, imgEl = null) {
  const safeFallback = normalizeAuraRgb(
    fallbackRgb?.[0] ?? 104,
    fallbackRgb?.[1] ?? 199,
    fallbackRgb?.[2] ?? 159
  );
  const url = String(coverUrl || '').trim();
  if (!url) return safeFallback;
  const cached = _auraColorCache.get(url);
  if (cached) return cached;
  if (typeof document === 'undefined') return safeFallback;

  const sampleImg = (/** @type {HTMLImageElement} */ el) => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 18;
      canvas.height = 18;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(el, 0, 0, 18, 18);
      const data = ctx.getImageData(0, 0, 18, 18).data;
      return sampleDominantRgbFromPixels(data);
    } catch {
      /* 跨域画布 tainted 是正常现象，改走同源 /proxy 或回退 */
      return null;
    }
  };

  if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
    const direct = sampleImg(imgEl);
    if (direct) {
      putAuraCache(url, direct);
      return direct;
    }
  }

  const inflight = _auraInFlight.get(url);
  if (inflight) return inflight;

  const isLocalOrData = url.startsWith('/') || url.startsWith('data:') || url.startsWith('blob:')
    || (typeof location !== 'undefined' && url.startsWith(location.origin));
  const isRemoteHttp = /^https?:\/\//i.test(url);
  if (!isLocalOrData && !isRemoteHttp) {
    putAuraCache(url, safeFallback);
    return safeFallback;
  }

  const probeSrc = isLocalOrData ? url : `/proxy?url=${encodeURIComponent(url)}`;
  const task = new Promise((resolve) => {
    const probe = new Image();
    probe.crossOrigin = 'anonymous';
    let settled = false;
    const finish = (/** @type {RgbTuple} */ rgb) => {
      if (settled) return;
      settled = true;
      _auraInFlight.delete(url);
      putAuraCache(url, rgb);
      resolve(rgb);
    };
    const timer = setTimeout(() => finish(safeFallback), 1800);
    probe.onload = () => {
      clearTimeout(timer);
      finish(sampleImg(probe) || safeFallback);
    };
    probe.onerror = () => {
      clearTimeout(timer);
      finish(safeFallback);
    };
    probe.src = probeSrc;
  });
  _auraInFlight.set(url, task);
  return task;
}

/**
 * 将 RGB 元组格式化为 CSS 变量值 ("r, g, b")
 * @param {RgbTuple} rgb
 * @returns {string}
 */
export function rgbTupleToCssVar(rgb) {
  const r = Math.max(0, Math.min(255, Math.round(rgb?.[0] ?? 104)));
  const g = Math.max(0, Math.min(255, Math.round(rgb?.[1] ?? 199)));
  const b = Math.max(0, Math.min(255, Math.round(rgb?.[2] ?? 159)));
  return `${r}, ${g}, ${b}`;
}

/**
 * 解析 CSS 变量里的 "r, g, b" 字符串为 RGB 元组
 * @param {string} raw
 * @returns {RgbTuple | null}
 */
export function parseCssRgbTuple(raw) {
  const m = String(raw || '').match(/(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/);
  if (!m) return null;
  return [
    Math.max(0, Math.min(255, Number(m[1]))),
    Math.max(0, Math.min(255, Number(m[2]))),
    Math.max(0, Math.min(255, Number(m[3]))),
  ];
}

/**
 * 在两组 RGB 之间按进度 t (0..1) 线性插值
 * @param {RgbTuple} from
 * @param {RgbTuple} to
 * @param {number} t
 * @returns {RgbTuple}
 */
export function lerpRgb(from, to, t) {
  const k = Math.max(0, Math.min(1, Number(t) || 0));
  return [
    Math.round(from[0] + (to[0] - from[0]) * k),
    Math.round(from[1] + (to[1] - from[1]) * k),
    Math.round(from[2] + (to[2] - from[2]) * k),
  ];
}

/**
 * @typedef {Object} AuraAnimState
 * @property {RgbTuple} current
 * @property {RgbTuple} target
 * @property {number} rafId
 */

/** @type {WeakMap<HTMLElement, Map<string, AuraAnimState>>} */
const _auraAnims = new WeakMap();

/**
 * 平滑过渡任意容器上的 `--gal-aura-rgb` / `--detail-aura-rgb` 封面氛围色
 * （原生 CSS 无法直接 transition 未注册的 "r, g, b" 字符串变量，这里以 60fps 三次缓出插值，
 *  支持快速切卡时的中途无缝转向，并在软件渲染/减弱动效模式下自动静默直达）。
 *
 * @param {HTMLElement | null | undefined} hostEl
 * @param {string} cssVarName
 * @param {RgbTuple} targetRgb
 * @param {{ durationMs?: number, instant?: boolean }} [opts]
 */
export function transitionAuraRgb(hostEl, cssVarName, targetRgb, opts = {}) {
  if (!hostEl || !cssVarName || !Array.isArray(targetRgb) || targetRgb.length < 3) return;
  /** @type {RgbTuple} */
  const dest = [
    Math.max(0, Math.min(255, Math.round(targetRgb[0]))),
    Math.max(0, Math.min(255, Math.round(targetRgb[1]))),
    Math.max(0, Math.min(255, Math.round(targetRgb[2]))),
  ];

  let byVar = _auraAnims.get(hostEl);
  if (!byVar) {
    byVar = new Map();
    _auraAnims.set(hostEl, byVar);
  }
  const prev = byVar.get(cssVarName);
  if (prev && prev.rafId && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(prev.rafId);
    prev.rafId = 0;
  }

  let startRgb = prev?.current || parseCssRgbTuple(hostEl.style.getPropertyValue(cssVarName));
  if (!startRgb && typeof getComputedStyle === 'function') {
    try {
      startRgb = parseCssRgbTuple(getComputedStyle(hostEl).getPropertyValue(cssVarName));
    } catch { /* 非浏览器环境忽略 */ }
  }

  const dur = Math.max(0, Number(opts.durationMs ?? 460));
  const sameColor = Boolean(
    startRgb
    && Math.abs(startRgb[0] - dest[0]) <= 1
    && Math.abs(startRgb[1] - dest[1]) <= 1
    && Math.abs(startRgb[2] - dest[2]) <= 1
  );

  if (opts.instant || dur === 0 || !startRgb || sameColor || typeof requestAnimationFrame !== 'function') {
    hostEl.style.setProperty(cssVarName, rgbTupleToCssVar(dest));
    byVar.set(cssVarName, { current: dest, target: dest, rafId: 0 });
    return;
  }

  /** @type {RgbTuple} */
  const from = [startRgb[0], startRgb[1], startRgb[2]];
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  /** @type {AuraAnimState} */
  const animState = { current: from, target: dest, rafId: 0 };
  byVar.set(cssVarName, animState);

  const step = (/** @type {number} */ now) => {
    animState.rafId = 0;
    if (!hostEl.isConnected) return;
    const elapsed = Math.max(0, (now || Date.now()) - t0);
    const p = Math.min(1, elapsed / dur);
    /* 三次缓出：初段响应迅速、尾段绵柔混色 */
    const eased = 1 - Math.pow(1 - p, 3);
    const cur = lerpRgb(from, dest, eased);
    animState.current = cur;
    hostEl.style.setProperty(cssVarName, rgbTupleToCssVar(cur));
    if (p < 1) {
      animState.rafId = requestAnimationFrame(step);
    }
  };
  animState.rafId = requestAnimationFrame(step);
}
