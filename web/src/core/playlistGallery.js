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
export const SONG_VIEW_STYLES = /** @type {const} */ (['list', 'lattice', 'stage', 'classic']);
export const PLAYLIST_DENSITIES = /** @type {const} */ (['compact', 'cozy', 'poster']);
export const PLAYLIST_FILTERS = /** @type {const} */ (['all', 'mine', 'cloud', 'quick']);

const PREFS_STORAGE_KEY = 'aria_pl_gallery_prefs_v1';
const SONG_PREFS_STORAGE_KEY = 'aria_song_gallery_prefs_v1';

/** @typedef {'lattice'|'stage'|'classic'} GalleryViewStyle */
/** @typedef {'list'|'lattice'|'stage'|'classic'} SongViewStyle */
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
 * 规范化歌曲列表视图模式（兼容旧版 'grid' → 'classic'）
 * @param {any} value
 * @returns {SongViewStyle}
 */
export function normalizeSongViewStyle(value) {
  const s = String(value || '').trim().toLowerCase();
  if (s === 'lattice' || s === 'stage' || s === 'classic' || s === 'list') return s;
  if (s === 'grid') return 'classic';
  return 'list';
}

/**
 * 读取持久化的歌曲列表视图偏好（光影晶格 / 封面展台 / 经典宫格 / 列表 + 三档密度）
 * @returns {{ viewStyle: SongViewStyle, density: GalleryDensity }}
 */
export function loadSongViewPrefs() {
  /** @type {any} */
  let raw = null;
  let legacyGrid = false;
  try {
    if (typeof localStorage !== 'undefined') {
      const text = localStorage.getItem(SONG_PREFS_STORAGE_KEY);
      if (text) raw = JSON.parse(text);
      else legacyGrid = localStorage.getItem('aria_song_view') === '1';
    }
  } catch { /* 隐私模式或解析失败时回退默认值 */ }
  const iface = (typeof globalThis !== 'undefined' && /** @type {any} */ (globalThis).appSettings?.interface) || null;
  const fallbackStyle = legacyGrid ? 'classic' : 'list';
  return {
    viewStyle: normalizeSongViewStyle(raw?.viewStyle ?? iface?.songViewStyle ?? fallbackStyle),
    density: normalizeGalleryDensity(raw?.density ?? iface?.songViewDensity ?? 'cozy'),
  };
}

/**
 * 保存歌曲列表视图偏好（localStorage + appSettings.interface 同步）
 * @param {{ viewStyle?: SongViewStyle, density?: GalleryDensity }} patch
 * @returns {{ viewStyle: SongViewStyle, density: GalleryDensity }}
 */
export function saveSongViewPrefs(patch) {
  const prev = loadSongViewPrefs();
  const next = {
    viewStyle: patch.viewStyle !== undefined ? normalizeSongViewStyle(patch.viewStyle) : prev.viewStyle,
    density: patch.density !== undefined ? normalizeGalleryDensity(patch.density) : prev.density,
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SONG_PREFS_STORAGE_KEY, JSON.stringify(next));
      localStorage.setItem('aria_song_view', next.viewStyle === 'list' ? '0' : '1');
    }
  } catch { /* 隐私模式忽略写失败 */ }
  try {
    const g = /** @type {any} */ (globalThis);
    if (g.appSettings && g.appSettings.interface) {
      g.appSettings.interface.songViewStyle = next.viewStyle;
      g.appSettings.interface.songViewDensity = next.density;
    }
    if (g.Aria) {
      g.Aria.__songView = next.viewStyle === 'list' ? 'list' : 'grid';
      g.Aria.__songGalleryView = next.viewStyle;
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
 * 生成封面去重键（忽略酷狗镜像域名与尺寸差异，避免同一首歌占两格四宫格）
 * @param {string} u
 * @returns {string}
 */
function normalizeCoverDedupKey(u) {
  const s = String(u || '').trim();
  if (!s) return '';
  const kg = s.match(/https?:\/\/[^/]*(?:kgimg\.com|kugou\.com)\/stdmusic\/(?:\d+|\{size\})\/([^?#]+)/i);
  if (kg && kg[1]) return `kgstd:${kg[1].toLowerCase()}`;
  return s;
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
  /** @type {Set<string>} */
  const seenKeys = new Set();
  const add = (/** @type {any} */ u) => {
    const s = String(u || '').trim();
    if (!s || s.includes('{size}')) return;
    const k = normalizeCoverDedupKey(s);
    if (seenKeys.has(k) || seen.length >= 4) return;
    seenKeys.add(k);
    seen.push(s);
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
 * 仅改网易公开封面尺寸。签名、未知参数和已更小的图片按原地址请求。
 * @param {string} url
 * @param {number} cssPixels
 * @param {number} dpr
 */
export function galleryThumbnail(url, cssPixels, dpr) {
  const m = /^(https:\/\/p\d+\.music\.126\.net\/[\w=-]+\/\d+\.jpg)(?:\?param=(\d+)y\2)?$/.exec(url);
  if (!m) return url;
  const size = [160, 320, 400, 500, 640, 800].find(n => n >= cssPixels * dpr * 1.06);
  return size && (!m[2] || Number(m[2]) > size) ? `${m[1]}?param=${size}y${size}` : url;
}

/**
 * 预加载、拼贴和卡片共用同一 URL，避免每种用途重新下载、解码。
 * @param {string} url
 * @param {string} density
 * @param {number} dpr
 */
export function rankGridCover(url, density, dpr) {
  return galleryThumbnail(url, density === 'poster' ? 260 : density === 'compact' ? 160 : 200, dpr);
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
 * 支持连续浮点 position（供 Apple Watch 表冠式无停顿滚轮动画直接驱动），
 * 当 position 为整数时与历史离散槽位完全一致。
 * @param {number} count
 * @param {number} activeIndex
 * @param {number} [maxVisibleSide=3]
 * @returns {VinylStageSlot[]}
 */
export function computeVinylStageSlots(count, activeIndex, maxVisibleSide = 3) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (n === 0) return [];
  const rawPos = Number(activeIndex);
  const center = Number.isFinite(rawPos) ? Math.max(-0.45, Math.min(n - 1 + 0.45, rawPos)) : 0;
  const sideCap = Math.max(1, Math.floor(Number(maxVisibleSide) || 3));
  const fadeMargin = 0.65;
  /** @type {VinylStageSlot[]} */
  const slots = [];
  for (let i = 0; i < n; i++) {
    const offset = i - center;
    const abs = Math.abs(offset);
    if (abs > sideCap + fadeMargin) {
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
    if (abs < 1e-4) {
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
    let tx;
    let tz;
    let ry;
    let scale;
    let opacity;
    if (abs < 1) {
      /* 中心到第 1 翼槽位连续平滑过渡：tx 线性匀速防表冠顿挫，tz/ry 用 smoothstep 柔化入场 */
      const sm = abs * abs * (3 - 2 * abs);
      tx = Number((sign * 204 * abs).toFixed(2));
      tz = Number((64 + (-86 - 64) * sm).toFixed(2));
      ry = Number((-sign * 32 * sm).toFixed(2));
      scale = Number((1 - 0.11 * abs).toFixed(3));
      opacity = Number((1 - 0.22 * abs).toFixed(3));
    } else {
      const dist = 204 + (abs - 1) * 112;
      tx = Number((sign * dist).toFixed(2));
      tz = Number((-(44 + abs * 42)).toFixed(2));
      ry = Number((-sign * Math.min(44, 24 + abs * 8)).toFixed(2));
      scale = Number(Math.max(0.66, 1 - abs * 0.11).toFixed(3));
      const baseOp = Math.max(0.28, 1 - Math.min(abs, sideCap) * 0.22);
      const edgeFade = abs > sideCap ? Math.max(0, 1 - (abs - sideCap) / fadeMargin) : 1;
      opacity = Number((baseOp * edgeFade).toFixed(3));
    }
    slots.push({
      index: i,
      offset,
      visible: true,
      isCenter: abs < 0.45,
      tx,
      tz,
      ry,
      scale,
      opacity,
      zIndex: Math.max(1, Math.round(30 - abs * 2)),
    });
  }
  return slots;
}

/**
 * 将鼠标滚轮 / 触控板事件归一化为横向等效像素增量
 * @param {WheelEvent|{ deltaX?: number, deltaY?: number, deltaMode?: number }} e
 * @returns {number}
 */
export function normalizeCrownWheelDelta(e) {
  if (!e) return 0;
  const dx = Number(e.deltaX) || 0;
  const dy = Number(e.deltaY) || 0;
  const raw = Math.abs(dx) > Math.abs(dy) ? dx : dy;
  if (!Number.isFinite(raw) || Math.abs(raw) < 0.5) return 0;
  if (e.deltaMode === 1) return raw * 32;
  if (e.deltaMode === 2) return raw * 240;
  return raw;
}

/**
 * 边界橡皮筋阻尼（仿 Apple Watch 表冠滚动到尽头的柔弹反馈）
 * @param {number} value
 * @param {number} maxIdx
 * @param {number} [limit=0.34]
 * @returns {number}
 */
function applyCrownRubberBand(value, maxIdx, limit = 0.34) {
  if (value < 0) {
    const over = -value;
    return -limit * (1 - 1 / (1 + over * 2.4));
  }
  if (value > maxIdx) {
    const over = value - maxIdx;
    return maxIdx + limit * (1 - 1 / (1 + over * 2.4));
  }
  return value;
}

/**
 * 创建 Apple Watch 表冠式连续旋转控制器（无 150ms 滚轮锁死 + 临界阻尼弹簧 + 自动磁吸停靠）
 * @param {{
 *   count: number,
 *   initialIndex?: number,
 *   onFrame: (pos: number, nearestIndex: number, rolling: boolean) => void,
 *   onIndexChange?: (nearestIndex: number) => void,
 *   onSettle?: (finalIndex: number) => void,
 *   reducedMotion?: () => boolean,
 * }} opts
 */
export function createStageCrownController(opts) {
  const total = Math.max(0, Math.floor(Number(opts?.count) || 0));
  const maxIdx = Math.max(0, total - 1);
  let pos = clampStageIndex(opts?.initialIndex || 0, total);
  let targetPos = pos;
  let vel = 0;
  let nearestIdx = pos;
  let rafId = 0;
  let lastTs = 0;
  let rolling = false;
  let destroyed = false;

  /** @type {ReturnType<typeof setTimeout>|null} */
  let snapTimer = null;
  let lastWheelAt = 0;
  let lastWheelSign = 0;
  let spinEnergy = 0;

  /* 拖动状态 */
  let dragging = false;
  let dragStartX = 0;
  let dragStartPos = 0;
  let dragLastX = 0;
  let dragLastAt = 0;
  let dragVelCardsPerSec = 0;

  const clearSnapTimer = () => {
    if (snapTimer) { clearTimeout(snapTimer); snapTimer = null; }
  };

  const emitNearestIfChanged = () => {
    const nextNearest = clampStageIndex(Math.round(pos), total);
    if (nextNearest !== nearestIdx) {
      nearestIdx = nextNearest;
      opts?.onIndexChange?.(nearestIdx);
    }
    return nearestIdx;
  };

  const stopLoop = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastTs = 0;
  };

  const finishSettle = () => {
    stopLoop();
    const finalIdx = clampStageIndex(Math.round(targetPos), total);
    pos = finalIdx;
    targetPos = finalIdx;
    vel = 0;
    rolling = false;
    emitNearestIfChanged();
    opts?.onFrame?.(pos, nearestIdx, false);
    opts?.onSettle?.(finalIdx);
  };

  const tick = (/** @type {number} */ ts) => {
    if (destroyed) return;
    rafId = 0;
    if (dragging) return;
    const dt = lastTs > 0 ? Math.max(0.004, Math.min(0.04, (ts - lastTs) / 1000)) : (1 / 60);
    lastTs = ts;

    if (opts?.reducedMotion?.()) {
      finishSettle();
      return;
    }

    /* 临界近阻尼弹簧（ζ ≈ 0.93）：跟手迅捷、无回弹晃眼、停靠干脆利落 */
    const stiffness = 185;
    const damping = 25.4;
    const accel = (targetPos - pos) * stiffness - vel * damping;
    vel += accel * dt;
    pos += vel * dt;

    emitNearestIfChanged();
    opts?.onFrame?.(pos, nearestIdx, true);

    const settled = !snapTimer
      && targetPos >= 0
      && targetPos <= maxIdx
      && Math.abs(targetPos - pos) < 0.008
      && Math.abs(vel) < 0.015;

    if (settled) {
      finishSettle();
      return;
    }
    rafId = requestAnimationFrame(tick);
  };

  const ensureLoop = () => {
    if (destroyed || dragging) return;
    if (!rolling) rolling = true;
    if (!rafId) {
      lastTs = 0;
      rafId = requestAnimationFrame(tick);
    }
  };

  const scheduleSnap = (delayMs = 115) => {
    clearSnapTimer();
    snapTimer = setTimeout(() => {
      snapTimer = null;
      if (destroyed || dragging) return;
      targetPos = clampStageIndex(Math.round(targetPos), total);
      ensureLoop();
    }, delayMs);
  };

  /**
   * 推送一次滚轮或触控板增量（连续滚动绝不丢帧、不锁死）
   * @param {number} deltaPx
   * @param {number} [nowMs]
   */
  const feedWheel = (deltaPx, nowMs = Date.now()) => {
    if (destroyed || total <= 1 || !Number.isFinite(deltaPx) || Math.abs(deltaPx) < 0.5) return;
    const sign = deltaPx > 0 ? 1 : -1;
    const dt = lastWheelAt > 0 ? (nowMs - lastWheelAt) : 999;

    if (sign !== lastWheelSign && lastWheelSign !== 0) {
      /* 反向旋转：立即卸掉旧方向惯性并从当前可视位置折返，跟手零拖泥带水 */
      spinEnergy = 0;
      vel *= 0.18;
      targetPos = pos;
    } else if (dt < 165) {
      /* 连续快速旋转表冠：柔和递增转速倍率（1.0x -> 1.55x），轻松飞掠数十个歌单 */
      spinEnergy = Math.min(0.55, spinEnergy + 0.09);
    } else {
      spinEnergy = Math.max(0, spinEnergy * 0.35);
    }
    lastWheelAt = nowMs;
    lastWheelSign = sign;

    const absPx = Math.abs(deltaPx);
    let step;
    if (dt >= 175 && absPx >= 60 && absPx <= 180) {
      /* 单格鼠标滚轮轻拨：精准推进整 1 格 */
      step = sign * 1;
    } else {
      /* 连续旋转 / 触控板细腻滚动：线性比例 + 连续表冠加速 */
      step = (deltaPx / 100) * (1 + spinEnergy);
    }

    const rawNext = targetPos + step;
    targetPos = applyCrownRubberBand(rawNext, maxIdx, 0.34);
    ensureLoop();
    scheduleSnap(115);
  };

  /**
   * 直接跳到指定索引（点击左右箭头 / 侧边封面 / 底部缩略图 / 键盘方向键）
   * @param {number} nextIdx
   * @param {boolean} [instant=false]
   */
  const goTo = (nextIdx, instant = false) => {
    if (destroyed || total <= 0) return;
    clearSnapTimer();
    spinEnergy = 0;
    const clamped = clampStageIndex(nextIdx, total);
    targetPos = clamped;
    if (instant || opts?.reducedMotion?.()) {
      finishSettle();
      return;
    }
    if (Math.abs(clamped - pos) < 0.001 && Math.abs(vel) < 0.002) {
      finishSettle();
      return;
    }
    ensureLoop();
  };

  /**
   * 相对当前目标步进（连续按键/连点支持叠加不丢步）
   * @param {number} delta
   */
  const stepBy = (delta) => {
    const base = Math.round(targetPos);
    goTo(base + (Number(delta) || 0), false);
  };

  const beginDrag = (/** @type {number} */ clientX, /** @type {number} */ nowMs = Date.now()) => {
    if (destroyed || total <= 1) return;
    clearSnapTimer();
    stopLoop();
    dragging = true;
    rolling = true;
    dragStartX = clientX;
    dragStartPos = pos;
    dragLastX = clientX;
    dragLastAt = nowMs;
    dragVelCardsPerSec = 0;
    vel = 0;
  };

  const moveDrag = (/** @type {number} */ clientX, /** @type {number} */ nowMs = Date.now()) => {
    if (!dragging || destroyed) return;
    const dt = Math.max(0.006, (nowMs - dragLastAt) / 1000);
    const deltaCards = -(clientX - dragLastX) / 185;
    dragVelCardsPerSec = dragVelCardsPerSec * 0.55 + (deltaCards / dt) * 0.45;
    dragLastX = clientX;
    dragLastAt = nowMs;
    const raw = dragStartPos - (clientX - dragStartX) / 185;
    pos = applyCrownRubberBand(raw, maxIdx, 0.34);
    targetPos = pos;
    emitNearestIfChanged();
    opts?.onFrame?.(pos, nearestIdx, true);
  };

  const endDrag = () => {
    if (!dragging || destroyed) return;
    dragging = false;
    const projected = pos + dragVelCardsPerSec * 0.14;
    vel = Math.max(-14, Math.min(14, dragVelCardsPerSec * 0.72));
    targetPos = clampStageIndex(Math.round(projected), total);
    ensureLoop();
  };

  const destroy = () => {
    destroyed = true;
    dragging = false;
    clearSnapTimer();
    stopLoop();
  };

  return {
    feedWheel,
    goTo,
    stepBy,
    beginDrag,
    moveDrag,
    endDrag,
    destroy,
    getPosition: () => pos,
    getTarget: () => targetPos,
    getIndex: () => nearestIdx,
    isRolling: () => rolling,
  };
}

/**
 * 同步底部横向歌单缩略条滚动位置：所有歌单完整展示，当前焦点自动平滑居中，不再截断丢焦点
 * @param {HTMLElement|null} railEl
 * @param {number} floatPos
 * @param {number} activeIdx
 * @param {HTMLElement[]} [cachedDots]
 * @param {boolean} [updateActiveClass=true]
 */
/** @type {WeakMap<HTMLElement, { len: number, clientW: number, maxScroll: number, centers: number[], lastActive: number }>} */
const _railMetricsCache = new WeakMap();

/**
 * 同步底部可横向滚动的展台缩略胶片条：
 *  - 热路径（updateActiveClass=false，60fps 表冠滚动中）复用缓存几何，零同步布局回流；
 *  - 索引变化时仅 O(1) 切换旧/新激活态，避免大歌单逐帧扫描数百个缩略图节点。
 *
 * @param {HTMLElement | null} railEl
 * @param {number} floatPos
 * @param {number} activeIdx
 * @param {HTMLElement[]} [cachedDots]
 * @param {boolean} [updateActiveClass=true]
 */
export function syncStageRailScroll(railEl, floatPos, activeIdx, cachedDots, updateActiveClass = true) {
  if (!railEl) return;
  const dots = Array.isArray(cachedDots) && cachedDots.length
    ? cachedDots
    : /** @type {HTMLElement[]} */ (Array.from(railEl.querySelectorAll('.pl-stage-dot')));
  if (!dots.length) return;

  let metrics = _railMetricsCache.get(railEl);

  if (updateActiveClass) {
    if (metrics && metrics.len === dots.length && metrics.lastActive >= 0 && metrics.lastActive < dots.length) {
      if (metrics.lastActive !== activeIdx) {
        const prevDot = dots[metrics.lastActive];
        if (prevDot) {
          prevDot.classList.remove('is-active');
          prevDot.setAttribute('aria-selected', 'false');
        }
      }
      const nextDot = dots[activeIdx];
      if (nextDot) {
        nextDot.classList.add('is-active');
        nextDot.setAttribute('aria-selected', 'true');
      }
    } else {
      for (let i = 0; i < dots.length; i++) {
        const d = dots[i];
        if (!d) continue;
        const isAct = i === activeIdx;
        d.classList.toggle('is-active', isAct);
        d.setAttribute('aria-selected', isAct ? 'true' : 'false');
      }
    }
  }

  /* 仅在首次挂载、条目数变化或结算重绘时量测一次几何，60fps 滚动中零强制 Layout */
  if (!metrics || metrics.len !== dots.length || (updateActiveClass && metrics.clientW <= 0)) {
    const clientW = railEl.clientWidth;
    const scrollW = railEl.scrollWidth;
    const maxScroll = Math.max(0, scrollW - clientW);
    const centers = new Array(dots.length);
    for (let i = 0; i < dots.length; i++) {
      const d = dots[i];
      centers[i] = d ? (d.offsetLeft + d.offsetWidth * 0.5) : 0;
    }
    metrics = { len: dots.length, clientW, maxScroll, centers, lastActive: activeIdx };
    _railMetricsCache.set(railEl, metrics);
    railEl.classList.toggle('is-overflowing', maxScroll > 2);
  } else if (updateActiveClass) {
    metrics.lastActive = activeIdx;
  }

  if (metrics.maxScroll <= 2 || metrics.clientW <= 0) return;

  const clampedPos = Math.max(0, Math.min(dots.length - 1, Number(floatPos) || 0));
  const lo = Math.floor(clampedPos);
  const hi = Math.min(dots.length - 1, Math.ceil(clampedPos));
  const frac = clampedPos - lo;
  const cxLo = metrics.centers[lo] ?? 0;
  const cxHi = metrics.centers[hi] ?? cxLo;
  const centerX = cxLo + (cxHi - cxLo) * frac;
  railEl.scrollLeft = Math.max(0, Math.min(metrics.maxScroll, centerX - metrics.clientW * 0.5));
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
 * 立即取消某元素上正在运行的氛围色过渡 rAF（避免卸载或快切时孤立动画空跑）
 * @param {HTMLElement | null | undefined} hostEl
 */
export function cancelAuraRgb(hostEl) {
  if (!hostEl) return;
  const byVar = _auraAnims.get(hostEl);
  if (!byVar) return;
  for (const st of byVar.values()) {
    if (st && st.rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(st.rafId);
      st.rafId = 0;
    }
  }
  byVar.clear();
}

/**
 * 平滑过渡任意容器上的 `--gal-aura-rgb` / `--detail-aura-rgb` 封面氛围色
 * （原生 CSS 无法直接 transition 未注册的 "r, g, b" 字符串变量，这里以 ~28Hz 节流三次缓出插值，
 *  在 300Hz 高刷屏下将大面积渐变重绘削减 10 倍，同时保持丝滑混色手感）。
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
  let lastPaintAt = -1;
  let lastWritten = '';
  /** @type {AuraAnimState} */
  const animState = { current: from, target: dest, rafId: 0 };
  byVar.set(cssVarName, animState);

  const step = (/** @type {number} */ now) => {
    animState.rafId = 0;
    if (!hostEl.isConnected) return;
    const ts = now || Date.now();
    const elapsed = Math.max(0, ts - t0);
    const p = Math.min(1, elapsed / dur);
    if (p < 1 && lastPaintAt >= 0 && (ts - lastPaintAt) < 36) {
      animState.rafId = requestAnimationFrame(step);
      return;
    }
    lastPaintAt = ts;
    /* 三次缓出：初段响应迅速、尾段绵柔混色 */
    const eased = 1 - Math.pow(1 - p, 3);
    const cur = lerpRgb(from, dest, eased);
    animState.current = cur;
    const cssVal = rgbTupleToCssVar(cur);
    if (cssVal !== lastWritten) {
      lastWritten = cssVal;
      hostEl.style.setProperty(cssVarName, cssVal);
    }
    if (p < 1) {
      animState.rafId = requestAnimationFrame(step);
    }
  };
  animState.rafId = requestAnimationFrame(step);
}

/* ============================================================
 * 分段胶囊滑块动画引擎（支持原地切换、重渲染跨帧续接与尺寸自校准）
 * ============================================================ */
/** @type {WeakMap<Element, { left: number, top: number, width: number, height: number }>} */
const _segThumbRectCache = new WeakMap();
/** @type {WeakSet<Element>} */
const _segResizeObserved = new WeakSet();
/** @type {Map<string, { left: number, top: number, width: number, height: number, ts: number }>} */
const _segPersistRectCache = new Map();
/** @type {Map<string, { visible: boolean, ts: number }>} */
const _densityPersistCache = new Map();

/**
 * 记录重渲染前密度控件的显隐态，使重渲染后也能平滑展开/收起
 * @param {string} persistKey
 * @param {boolean} visible
 */
export function snapshotDensityVisible(persistKey, visible) {
  if (!persistKey) return;
  _densityPersistCache.set(persistKey, { visible: Boolean(visible), ts: Date.now() });
}

/**
 * 消费密度控件重渲染前的显隐态，返回过渡前的起始可见态（无变化时返回 null）
 * @param {string} persistKey
 * @param {boolean} nowVisible
 * @returns {boolean | null}
 */
export function consumeDensityTransition(persistKey, nowVisible) {
  if (!persistKey) return null;
  const saved = _densityPersistCache.get(persistKey);
  _densityPersistCache.delete(persistKey);
  if (!saved || (Date.now() - saved.ts) > 900) return null;
  return saved.visible !== Boolean(nowVisible) ? saved.visible : null;
}

/**
 * 在可能触发容器重渲染的分段切换前，记录当前激活胶囊的位置快照
 * @param {HTMLElement | null} groupEl
 * @param {string} persistKey
 */
export function snapshotSegmentedThumb(groupEl, persistKey) {
  if (!groupEl || !persistKey) return;
  const active = /** @type {HTMLElement | null} */ (groupEl.querySelector('.is-active, .active'));
  if (!active || active.offsetWidth <= 0) return;
  _segPersistRectCache.set(persistKey, {
    left: active.offsetLeft,
    top: active.offsetTop,
    width: active.offsetWidth,
    height: active.offsetHeight,
    ts: Date.now(),
  });
}

/**
 * 挂载并平滑滑动分段胶囊内的 `.pl-seg-thumb` 弹簧指示药丸。
 * 使用组内局部坐标 + ResizeObserver 自校准，确保外部布局变动或右侧控件收起时绝不错位；
 * 同步派发带局部坐标的 `aria:seg-slide` 事件，供 Liquid Glass WebGL2 实时跟随。
 * @param {HTMLElement | null} groupEl
 * @param {{ animate?: boolean, persistKey?: string }} [opts]
 */
export function syncSegmentedThumb(groupEl, opts = {}) {
  if (!groupEl || typeof document === 'undefined') return;
  const active = /** @type {HTMLElement | null} */ (groupEl.querySelector('.is-active, .active'));
  let thumb = /** @type {HTMLElement | null} */ (groupEl.querySelector(':scope > .pl-seg-thumb'));
  let newlyMounted = false;

  /* 先完成全部布局测量，再决定是否插入 thumb 节点，彻底避免 Write-then-Read 强制同步回流 */
  const next = (active && active.offsetWidth > 0)
    ? {
        left: active.offsetLeft,
        top: active.offsetTop,
        width: active.offsetWidth,
        height: active.offsetHeight,
      }
    : null;
  const initGroupW = !_segResizeObserved.has(groupEl) ? groupEl.offsetWidth : 0;

  if (!thumb) {
    thumb = document.createElement('span');
    thumb.className = 'pl-seg-thumb';
    thumb.setAttribute('aria-hidden', 'true');
    groupEl.insertBefore(thumb, groupEl.firstChild);
    newlyMounted = true;
  }

  /* 绑定一次性 ResizeObserver：仅当组宽真实变化（字体就绪/窗口缩放/文案变更）时零漂移重对齐，不打断切换动画 */
  if (!_segResizeObserved.has(groupEl) && typeof ResizeObserver === 'function') {
    _segResizeObserved.add(groupEl);
    let lastGroupW = initGroupW;
    try {
      const ro = new ResizeObserver(() => {
        if (!groupEl.isConnected) {
          ro.disconnect();
          return;
        }
        const curW = groupEl.offsetWidth;
        if (curW <= 0 || Math.abs(curW - lastGroupW) <= 1) return;
        lastGroupW = curW;
        syncSegmentedThumb(groupEl, { animate: false });
      });
      ro.observe(groupEl);
    } catch { /* 非浏览器环境忽略 */ }
  }

  if (!active || !next) {
    thumb.classList.remove('is-visible');
    if (active && typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (groupEl.isConnected && active.offsetWidth > 0) {
          syncSegmentedThumb(groupEl, opts);
        }
      });
    }
    return;
  }
  let prev = _segThumbRectCache.get(groupEl) || null;
  let fromPersisted = false;
  if (!prev && opts.persistKey) {
    const saved = _segPersistRectCache.get(opts.persistKey);
    if (saved && (Date.now() - saved.ts) < 900) {
      prev = saved;
      fromPersisted = true;
      _segPersistRectCache.delete(opts.persistKey);
    }
  }

  const commit = (/** @type {{ left: number, top: number, width: number, height: number }} */ r) => {
    thumb.style.width = `${r.width}px`;
    thumb.style.height = `${r.height}px`;
    thumb.style.transform = `translate3d(${r.left}px, ${r.top}px, 0)`;
  };

  const moved = Boolean(
    prev
    && (Math.abs(prev.left - next.left) > 1 || Math.abs(prev.width - next.width) > 1)
  );
  const animate = opts.animate !== false && moved;

  if (animate && prev && (newlyMounted || fromPersisted)) {
    thumb.classList.add('is-no-anim');
    commit(prev);
    groupEl.classList.add('is-thumb-ready');
    thumb.classList.add('is-visible');
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (!thumb || !thumb.isConnected) return;
          thumb.classList.remove('is-no-anim');
          commit(next);
        });
      });
    } else {
      thumb.classList.remove('is-no-anim');
      commit(next);
    }
  } else if (!animate) {
    thumb.classList.add('is-no-anim');
    commit(next);
    groupEl.classList.add('is-thumb-ready');
    thumb.classList.add('is-visible');
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (thumb && thumb.isConnected) thumb.classList.remove('is-no-anim');
      });
    } else {
      thumb.classList.remove('is-no-anim');
    }
  } else {
    groupEl.classList.add('is-thumb-ready');
    thumb.classList.remove('is-no-anim');
    commit(next);
    thumb.classList.add('is-visible');
  }
  _segThumbRectCache.set(groupEl, next);

  if (animate && prev && typeof CustomEvent === 'function' && typeof groupEl.getBoundingClientRect === 'function') {
    const gr = groupEl.getBoundingClientRect();
    const fromRect = { left: gr.left + prev.left, top: gr.top + prev.top, width: prev.width, height: prev.height };
    const toRect = { left: gr.left + next.left, top: gr.top + next.top, width: next.width, height: next.height };
    if (Math.abs(next.left - prev.left) > 3) {
      document.dispatchEvent(new CustomEvent('aria:seg-slide', {
        detail: {
          group: groupEl,
          fromLocal: prev,
          toLocal: next,
          fromRect,
          toRect,
        },
      }));
    }
  }
}
