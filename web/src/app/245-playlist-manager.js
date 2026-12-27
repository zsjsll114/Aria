/* ============================================================
 * 245-playlist-manager.js — 右下角快捷管理"当前播放队列"
 * 列表样式与搜索页一致(封面/歌名/歌手/收藏) + 丝滑拖拽排序
 * 拖拽时其他歌曲以FLIP动画让位(惯性缓动)，松手落位commit
 * ============================================================ */
import { loadPlaylistTrack, openAddToPlaylist } from './135-crossfade.js';
import { audio } from './20-lyrics-render.js';
import { getFavoriteKeySet, makeSongKey, toggleFavCore } from './120-search-results.js';
import { setPlayMode } from './75-play-mode.js';
import { esc } from '../utils/formatters.js';
import { songSourceIconHtml } from '../utils/platformIcons.js';
import { registerAudioListener } from '../core/dualDeck.js';
import { countPlaylistDuplicates, dedupePlaylistTracks, enqueuePlayNext, formatQueueTrackDuration } from '../core/playlistQueue.js';
import { harmonicTrackKey, loadHarmonicMetaMap, sortQueueHarmonically } from '../core/harmonicSort.js';
import { logCatch } from '../services/log.js';

(function () {
  const toggle = document.getElementById('playlistManagerToggle');
  const panel = document.getElementById('plmPanel');
  const mask = document.getElementById('plmMask');
  const listEl = document.getElementById('plmList');
  const countEl = document.getElementById('plmCount');
  const clearBtn = document.getElementById('plmClear');
  const closeBtn = document.getElementById('plmClose');
  if (!toggle || !panel) return;

  let drag = null;
  let _clearedUndo = null;
  let _clearedUndoTimer = null;
  let _filterQuery = '';
  function clearUndoState() {
    _clearedUndo = null;
    if (_clearedUndoTimer) { clearTimeout(_clearedUndoTimer); _clearedUndoTimer = null; }
  }
  function getPlaylist() { return globalThis.playlist || (globalThis.playlist = []); }
  function isOpen() { return panel.classList.contains('visible'); }

  /* ---- 队列快捷搜索栏（曲目 >= 6 首自动显现，支持按歌名/歌手瞬时过滤） ---- */
  const filterWrap = document.createElement('div');
  filterWrap.id = 'plmFilterBar';
  filterWrap.className = 'plm-filter-bar';
  filterWrap.style.display = 'none';
  filterWrap.innerHTML = `<svg class="plm-filter-ico" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><line x1="20" y1="20" x2="16.65" y2="16.65"></line></svg><input type="text" id="plmFilterInput" class="plm-filter-input" placeholder="筛选队列歌曲或歌手..." autocomplete="off" spellcheck="false" /><span id="plmFilterBadge" class="plm-filter-badge"></span><button type="button" id="plmFilterClear" class="plm-filter-clear" title="清空筛选" aria-label="清空筛选" style="display:none">&times;</button>`;
  if (listEl && listEl.parentNode === panel) {
    panel.insertBefore(filterWrap, listEl);
  }
  const filterInput = /** @type {HTMLInputElement|null} */ (filterWrap.querySelector('#plmFilterInput'));
  const filterClear = /** @type {HTMLButtonElement|null} */ (filterWrap.querySelector('#plmFilterClear'));
  const filterBadge = /** @type {HTMLElement|null} */ (filterWrap.querySelector('#plmFilterBadge'));
  function setFilterQuery(nextQ) {
    _filterQuery = String(nextQ || '').trim();
    if (filterInput && filterInput.value !== nextQ) filterInput.value = String(nextQ || '');
    if (filterClear) filterClear.style.display = _filterQuery ? 'inline-flex' : 'none';
    render();
  }
  filterInput?.addEventListener('input', () => {
    setFilterQuery(filterInput.value);
  });
  filterInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && _filterQuery) {
      e.preventDefault();
      e.stopPropagation();
      setFilterQuery('');
    }
  });
  filterClear?.addEventListener('click', (e) => {
    e.stopPropagation();
    setFilterQuery('');
    filterInput?.focus();
  });

  function scrollToCurrentTrack(smooth = false) {
    const activeEl = listEl.querySelector('.now-playing-active');
    if (!activeEl) return false;
    activeEl.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
    if (smooth) {
      activeEl.classList.remove('plm-locate-flash');
      void activeEl.offsetWidth;
      activeEl.classList.add('plm-locate-flash');
      setTimeout(() => activeEl.classList.remove('plm-locate-flash'), 900);
    }
    return true;
  }
  function open() {
    if (getPlaylist().length > 0) clearUndoState();
    panel.classList.add('visible');
    mask.classList.add('visible');
    render();
    requestAnimationFrame(() => scrollToCurrentTrack(false));
  }
  function close() { panel.classList.remove('visible'); mask.classList.remove('visible'); dragCleanup(); }

  /* ---- 收藏 ---- */
  function toggleFav(track) {
    toggleFavCore(track);
    render();
  }

  const FAV_SVG = (on) => `<svg viewBox="0 0 24 24" width="14" height="14" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"></path></svg>`;
  const DEL_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"></line><line x1="18" y1="6" x2="6" y2="18"></line></svg>`;

  function render() {
    const prevScrollTop = listEl.scrollTop;
    const pl = getPlaylist();
    const cur = typeof globalThis.currentTrackIndex === 'number' ? globalThis.currentTrackIndex : 0;
    if (pl.length > 0 && cur >= 0 && cur < pl.length) {
      countEl.textContent = `${cur + 1} / ${pl.length} 首`;
    } else {
      countEl.textContent = pl.length ? `${pl.length} 首` : '0 首';
    }
    clearBtn.style.display = pl.length ? 'inline-flex' : 'none';
    const showFilter = pl.length >= 6 || Boolean(_filterQuery);
    filterWrap.style.display = showFilter ? 'flex' : 'none';
    if (!showFilter && _filterQuery) _filterQuery = '';
    syncHeaderButtons();
    if (!pl.length) {
      if (filterBadge) filterBadge.textContent = '';
      listEl.innerHTML = _clearedUndo
        ? '<div class="plm-empty"><span>队列已清空</span><button type="button" class="plm-undo-btn" id="plmUndoClearBtn">撤销清空</button></div>'
        : '<div class="plm-empty">队列为空</div>';
      return;
    }
    const qLower = _filterQuery.toLowerCase();
    const isFiltered = Boolean(qLower);
    const favKeySet = getFavoriteKeySet();
    let html = '';
    let matchedCount = 0;
    const harmonicMap = loadHarmonicMetaMap();
    pl.forEach((t, i) => {
      const rawTitle = String((t && (t.title || t.song || t.name)) || '未知歌曲');
      const rawArtist = String((t && (t.artist || t.singer)) || '未知歌手');
      if (isFiltered) {
        if (!rawTitle.toLowerCase().includes(qLower) && !rawArtist.toLowerCase().includes(qLower)) {
          return;
        }
      }
      matchedCount++;
      const active = (i === cur);
      const title = esc(rawTitle);
      const artist = esc(rawArtist);
      const durLabel = formatQueueTrackDuration(t);
      const hMeta = harmonicMap[harmonicTrackKey(t)];
      const hTagParts = [];
      if (hMeta && hMeta.camelot) hTagParts.push(hMeta.camelot);
      if (hMeta && hMeta.bpm) hTagParts.push(`${hMeta.bpm}BPM`);
      const hBadge = hTagParts.length ? ` <span class="plm-harmonic-badge">${esc(hTagParts.join(' · '))}</span>` : '';
      const cover = esc((t && t.cover) || '');
      const srcIconHtml = songSourceIconHtml(t, 13);
      const fav = favKeySet.has(makeSongKey(t));
      const n = String(i + 1).padStart(2, '0');
      const tipText = isFiltered
        ? (active ? '正在播放（清空筛选后可拖拽排序）' : '点击播放（清空筛选后可拖拽排序）')
        : (active ? '正在播放，拖拽可排序' : '点击播放，拖拽可排序');
      html += `<div class="result-item plm-item${active ? ' now-playing-active' : ''}${isFiltered ? ' plm-filtered' : ''}${drag && drag.srcIdx === i ? ' plm-source' : ''}" data-idx="${i}" data-play="${i}" title="${tipText}">
        <span class="plm-rank">${n}</span>
        <img class="result-cover" src="${cover}" alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">
        <div class="result-info">
          <div class="result-title">${title}</div>
          <div class="result-artist result-artist-with-src">${srcIconHtml}<span class="result-artist-txt">${artist}${durLabel ? ` <span class="plm-dur">· ${esc(durLabel)}</span>` : ''}${hBadge}</span></div>
        </div>
        <span class="result-status">${active ? '正在播放' : ''}</span>
        <div class="result-actions">
          <button class="result-action-btn" data-savepl="${i}" title="添加到歌单">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
          </button>
          <button class="result-action-btn${fav ? ' active-fav' : ''}" data-fav="${i}" title="${fav ? '取消收藏' : '收藏'}">${FAV_SVG(fav)}</button>
          <button class="result-action-btn plm-del" data-del="${i}" title="从队列移除">${DEL_SVG}</button>
        </div>
      </div>`;
    });
    if (filterBadge) {
      filterBadge.textContent = isFiltered ? `${matchedCount}/${pl.length}` : '';
    }
    if (isFiltered && matchedCount === 0) {
      listEl.innerHTML = `<div class="plm-empty"><span>没有匹配的歌曲</span><button type="button" class="plm-undo-btn" id="plmResetFilterBtn">清空筛选</button></div>`;
      return;
    }
    listEl.innerHTML = html;
    if (prevScrollTop > 0) listEl.scrollTop = Math.min(prevScrollTop, Math.max(0, listEl.scrollHeight - listEl.clientHeight));
  }

  /* ---- 拖拽：FLIP 让位动画 ---- */
  let ghost = null;
  /* ★ 真实拖拽结束后 350ms 内抑制 click，避免松手误触发播放 */
  let lastWasDrag = false, lastWasDragT = null;

  function dragCleanup() {
    if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
    ghost = null; drag = null;
    /* ★ 复原 pointerdown 给被点项加的 plm-source 灰色遮罩 */
    listEl.querySelectorAll('.plm-item.plm-source').forEach(el => el.classList.remove('plm-source'));
  }

  /* 把被拖项的占位元素移到 target 槽位，其余项用 FLIP 平滑让位 */
  function reorderPreview(target) {
    const items = Array.from(listEl.querySelectorAll('.plm-item'));
    const source = items.find(el => +el.dataset.idx === drag.srcIdx);
    if (!source) return;
    const others = items.filter(el => el !== source);
    const before = others.slice(0, target);
    const after = others.slice(target);
    const seq = before.concat(source, after);

    /* FLIP: First - 记录原位置 */
    items.forEach(el => { el._top = el.offsetTop; });
    /* Invert 在一帧内更新（无过渡），再到原位置 */
    seq.forEach(el => listEl.appendChild(el));
    requestAnimationFrame(() => {
      items.forEach(el => {
        const d = el.offsetTop - el._top; /* 新位置 - 旧位置 */
        if (d === 0) return;
        el.classList.add('flip-no-trans');
        /* ★ 取反：先把元素"钉回"旧位置(translateY=-d)，再移除过渡回到新位置，
           其他卡片才表现为正确地让位滑动；原实现 translateY(+d) 方向相反 */
        el.style.transform = `translateY(${-d}px)`;
        requestAnimationFrame(() => {
          void el.offsetWidth; /* 强制重排 */
          el.classList.remove('flip-no-trans');
          el.style.transform = '';
        });
      });
    });
  }

  function refreshDragMetrics() {
    if (!drag) return;
    const others = Array.from(listEl.querySelectorAll('.plm-item')).filter((el) => +el.dataset.idx !== drag.srcIdx);
    drag.midYs = others.map((el) => {
      const rr = el.getBoundingClientRect();
      return rr.top + rr.height / 2;
    });
    drag.otherCount = others.length;
  }

  listEl.addEventListener('scroll', () => {
    if (drag && drag.moved) refreshDragMetrics();
  }, { passive: true });

  listEl.addEventListener('pointerdown', (e) => {
    if (_filterQuery) return;
    const item = e.target.closest('.plm-item');
    if (!item) return;
    if (e.target.closest('button')) return;
    if (e.target.closest('.result-status')) return;
    const r = item.getBoundingClientRect();
    drag = {
      srcIdx: +item.dataset.idx,
      target: +item.dataset.idx,
      startX: e.clientX,
      startY: e.clientY,
      grabX: e.clientX - r.left,
      grabY: e.clientY - r.top,
      moved: false,
      midYs: [],
      otherCount: 0,
    };
    refreshDragMetrics();

    ghost = item.cloneNode(true);
    ghost.classList.remove('plm-source', 'now-playing-active');
    ghost.classList.add('plm-ghost');
    ghost.style.width = r.width + 'px';
    ghost.style.height = r.height + 'px';
    ghost.style.left = '0px';
    ghost.style.top = '0px';
    ghost.style.transform = `translate3d(${r.left}px, ${r.top}px, 0)`;
    document.body.appendChild(ghost);
    item.classList.add('plm-source');
    e.preventDefault();
  });

  window.addEventListener('pointermove', (e) => {
    if (!drag || !ghost) return;
    const dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 8) drag.moved = true;
    ghost.style.transform = `translate3d(${e.clientX - drag.grabX}px, ${e.clientY - drag.grabY}px, 0)`;
    if (!drag.moved) return;

    const gy = e.clientY;
    const midYs = drag.midYs || [];
    let target = 0;
    for (let i = 0; i < midYs.length; i++) {
      if (gy > midYs[i]) target++;
    }
    target = Math.max(0, Math.min(target, drag.otherCount));
    if (target !== drag.target) {
      drag.target = target;
      reorderPreview(target);
      requestAnimationFrame(() => refreshDragMetrics());
    }
  }, { passive: true });

  window.addEventListener('pointerup', () => { commit(); });
  window.addEventListener('pointercancel', () => { dragCleanup(); render(); });

  function commit() {
    if (!drag) return;
    const wasDrag = drag.moved;
    /* ★ 纯点击（未拖拽）：不重排、不 render——render 会重建 innerHTML、把被点击项从 DOM 移除，
       导致紧随的 click 事件目标丢失而无法切歌。直接复原并把播放交给 click 处理。 */
    if (!wasDrag) { dragCleanup(); return; }
    const pl = getPlaylist();
    const m = pl[drag.srcIdx];
    const rest = pl.filter((_, i) => i !== drag.srcIdx);
    const arr = rest.slice();
    arr.splice(drag.target, 0, m);
    const cur = globalThis.currentTrackIndex;
    pl.length = 0; pl.push(...arr);
    if (cur === drag.srcIdx) globalThis.currentTrackIndex = arr.indexOf(m);
    else if (cur > drag.srcIdx && cur <= drag.target) globalThis.currentTrackIndex = cur - 1;
    else if (cur < drag.srcIdx && cur >= drag.target) globalThis.currentTrackIndex = cur + 1;
    dragCleanup();
    render();
    if (wasDrag) {
      lastWasDrag = true;
      clearTimeout(lastWasDragT);
      lastWasDragT = setTimeout(() => { lastWasDrag = false; }, 350);
    }
  }

  /* ---- 开关 ---- */
  // 工作台和舞台共用队列。高级整理保留原有筛选、去重和撤销。
  panel.addEventListener('aria:manage-queue', open);
  toggle.addEventListener('click', (e) => {
    e.stopPropagation();
    if (isOpen()) return close();
    if (typeof Aria !== 'undefined' && Aria.stagePanel) return Aria.stagePanel.toggle();
    open();
  });
  closeBtn.addEventListener('click', close);
  mask.addEventListener('click', close);

  /* ---- 随机排序（洗牌一次，之后顺序播放）----
   * ★ 只打乱当前队列 globalThis.playlist，不写回任何歌单存储；
   *   正在播放的曲目跟随索引移动，播完按新顺序继续（_stepTrack sequence 步进）。
   * ★ 若当前处于随机播放模式，洗牌没有意义（切歌时另行随机抽取，95-track-loading
   *   _stepTrack），自动切回顺序播放让"洗牌+顺序"语义成立。 */
  function shuffleQueue() {
    const pl = getPlaylist();
    if (pl.length < 2) return;
    const cur = typeof globalThis.currentTrackIndex === 'number' ? globalThis.currentTrackIndex : 0;
    const playing = pl[cur];
    for (let i = pl.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pl[i]; pl[i] = pl[j]; pl[j] = tmp;
    }
    if (playing) globalThis.currentTrackIndex = pl.indexOf(playing);
    const switched = (globalThis.playMode === 'random');
    if (switched) setPlayMode('sequence');
    render();
    if (typeof window.showToast === 'function') {
      window.showToast(switched ? '已随机排序，并切回顺序播放' : '已随机排序，按新顺序播放');
    }
  }

  function harmonicSortQueue() {
    const pl = getPlaylist();
    if (pl.length < 3) {
      if (typeof window.showToast === 'function') window.showToast('至少需要 3 首曲目才能执行调性顺排');
      return;
    }
    const cur = typeof globalThis.currentTrackIndex === 'number' ? globalThis.currentTrackIndex : 0;
    const res = sortQueueHarmonically(pl, cur);
    pl.splice(0, pl.length, ...res.sortedPlaylist);
    globalThis.currentTrackIndex = res.newCurrentIndex;
    const switched = (globalThis.playMode === 'random');
    if (switched) setPlayMode('sequence');
    render();
    requestAnimationFrame(() => scrollToCurrentTrack(false));
    if (typeof window.showToast === 'function') {
      if (res.analyzedCount >= 2) {
        window.showToast(`调性顺排完成 · 已衔接 ${res.analyzedCount} 首调性/BPM · 顺滑度 ${res.smoothnessScore}%`);
      } else {
        window.showToast('已按可用节拍顺排 · 在「音轨混音 → AI 曲目解析」解析更多曲目可启用 Camelot 调性混音');
      }
    }
  }

  if (typeof window !== 'undefined') {
    /* 130-playlists「当前播放」详情页复用同一份洗牌逻辑 */
    globalThis.__shufflePlayQueue = shuffleQueue;
    if (typeof Aria !== 'undefined') {
      Aria.harmonicSortQueue = harmonicSortQueue;
    }
  }

  function restoreClearedQueue() {
    if (!_clearedUndo || !Array.isArray(_clearedUndo.list) || !_clearedUndo.list.length) return false;
    const pl = getPlaylist();
    const snap = _clearedUndo;
    clearUndoState();
    pl.splice(0, pl.length, ...snap.list);
    globalThis.currentTrackIndex = Math.max(0, Math.min(snap.idx || 0, pl.length - 1));
    render();
    requestAnimationFrame(() => scrollToCurrentTrack(false));
    if (typeof globalThis.showToast === 'function') globalThis.showToast('已恢复播放队列');
    return true;
  }

  clearBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const doClear = () => {
      const pl = getPlaylist();
      if (pl.length > 0) {
        clearUndoState();
        _clearedUndo = { list: pl.map(item => ({ ...item })), idx: Number(globalThis.currentTrackIndex) || 0 };
        _clearedUndoTimer = setTimeout(() => {
          clearUndoState();
          if (isOpen() && getPlaylist().length === 0) render();
        }, 15000);
      }
      globalThis.playlist.length = 0;
      globalThis.currentTrackIndex = 0;
      render();
      if (typeof globalThis.showToast === 'function') globalThis.showToast('已清空播放队列');
    };
    if (typeof window.showGlassConfirm === 'function') {
      window.showGlassConfirm({
        title: '清空播放队列',
        desc: '确定要清空当前整个播放队列吗？（清空后 15 秒内可撤销）',
        danger: true,
      }).then(ok => { if (ok) doClear(); });
    } else if (window.confirm('清空当前整个播放队列？')) {
      doClear();
    }
  });

  /* ---- 队尾自动续推开关（队列剩 ≤3 首时自动追加每日推荐，135 钩子消费） ---- */
  const headerEl = panel.querySelector('.plm-header');
  globalThis.__autoRefill = (() => { try { return localStorage.getItem('aria_auto_refill') === '1'; } catch { return false; } })();
  const refillBtn = document.createElement('button');
  refillBtn.type = 'button';
  refillBtn.className = 'plm-clear plm-refill';
  const refillPaint = () => {
    refillBtn.textContent = globalThis.__autoRefill ? '续推·开' : '续推';
    refillBtn.title = '队列剩余 ≤3 首时自动追加每日推荐，让列表一直续上（点击切换）';
    refillBtn.style.color = globalThis.__autoRefill ? 'var(--theme-color, #E8BE6A)' : '';
    refillBtn.style.borderColor = globalThis.__autoRefill ? 'var(--theme-color, #E8BE6A)' : '';
  };
  refillPaint();
  refillBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    globalThis.__autoRefill = !globalThis.__autoRefill;
    try { localStorage.setItem('aria_auto_refill', globalThis.__autoRefill ? '1' : '0'); } catch { /* ignore */ }
    refillPaint();
  });
  if (headerEl && document.getElementById('plmClear')) {
    headerEl.insertBefore(refillBtn, document.getElementById('plmClear'));
  }

  /* ---- 随机排序按钮（只洗队列，不动歌单存储） ---- */
  const shuffleBtn = document.createElement('button');
  shuffleBtn.type = 'button';
  shuffleBtn.className = 'plm-clear plm-shuffle';
  shuffleBtn.textContent = '随机排序';
  shuffleBtn.title = '打乱当前播放队列的顺序（不影响歌单原顺序），之后按新顺序播放；随机播放模式下会自动切回顺序播放';
  shuffleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    shuffleQueue();
  });
  const locateBtn = document.createElement('button');
  locateBtn.type = 'button';
  locateBtn.id = 'plmLocate';
  locateBtn.className = 'plm-locate';
  locateBtn.title = '定位当前播放曲目';
  locateBtn.setAttribute('aria-label', '定位当前播放曲目');
  locateBtn.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M12 2v3M12 19v3M2 12h3M19 12h3"></path></svg>';
  locateBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!scrollToCurrentTrack(true) && typeof globalThis.showToast === 'function') {
      globalThis.showToast('当前队列为空');
    }
  });
  const harmonicBtn = document.createElement('button');
  harmonicBtn.type = 'button';
  harmonicBtn.className = 'plm-clear plm-harmonic';
  harmonicBtn.textContent = '调性顺排';
  harmonicBtn.title = 'Harmonic Automix 2.0：按 Camelot 调性轮与 BPM 连续性智能重排当前队列，让切歌更丝滑';
  harmonicBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    harmonicSortQueue();
  });

  function dedupeQueue() {
    const pl = getPlaylist();
    if (pl.length < 2) return;
    const cur = typeof globalThis.currentTrackIndex === 'number' ? globalThis.currentTrackIndex : 0;
    const res = dedupePlaylistTracks(pl, cur);
    if (res.removedCount <= 0) {
      if (typeof window.showToast === 'function') window.showToast('当前队列没有重复曲目');
      return;
    }
    pl.splice(0, pl.length, ...res.playlist);
    globalThis.currentTrackIndex = res.currentIndex;
    render();
    requestAnimationFrame(() => scrollToCurrentTrack(false));
    if (typeof window.showToast === 'function') {
      window.showToast(`已移除 ${res.removedCount} 首重复曲目`);
    }
  }

  const dedupeBtn = document.createElement('button');
  dedupeBtn.type = 'button';
  dedupeBtn.id = 'plmDedupe';
  dedupeBtn.className = 'plm-clear plm-dedupe';
  dedupeBtn.textContent = '去重';
  dedupeBtn.title = '移除队列中重复曲目（保留当前正在播放的条目）';
  dedupeBtn.style.display = 'none';
  dedupeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    dedupeQueue();
  });

  function syncHeaderButtons() {
    const pl = getPlaylist();
    const len = pl.length;
    const dupCount = len >= 2 ? countPlaylistDuplicates(pl) : 0;
    shuffleBtn.style.display = len >= 2 ? 'inline-flex' : 'none';
    harmonicBtn.style.display = len >= 3 ? 'inline-flex' : 'none';
    locateBtn.style.display = len >= 2 ? 'inline-flex' : 'none';
    dedupeBtn.style.display = dupCount > 0 ? 'inline-flex' : 'none';
    if (dupCount > 0) dedupeBtn.textContent = `去重 (${dupCount})`;
  }
  syncHeaderButtons();
  if (headerEl && document.getElementById('plmClear')) {
    headerEl.insertBefore(locateBtn, refillBtn);
    headerEl.insertBefore(dedupeBtn, document.getElementById('plmClear'));
    headerEl.insertBefore(harmonicBtn, document.getElementById('plmClear'));
    headerEl.insertBefore(shuffleBtn, document.getElementById('plmClear'));
  }
  /* 队列长度变化时同步显隐（render 是模块内函数，借 play 事件与开面板时机刷新） */
  panel.addEventListener('transitionend', syncHeaderButtons);
  if (audio) registerAudioListener('play', syncHeaderButtons);

  if (typeof Aria !== 'undefined') {
    Aria.enqueuePlayNextTrack = function (rawTrack, fallbackSource = '') {
      const pl = getPlaylist();
      const curIdx = typeof globalThis.currentTrackIndex === 'number' ? globalThis.currentTrackIndex : 0;
      const res = enqueuePlayNext(pl, rawTrack, fallbackSource, curIdx);
      if (Number.isInteger(res.currentIndex)) {
        globalThis.currentTrackIndex = res.currentIndex;
      }
      if (res.added || res.moved) clearUndoState();
      if (isOpen()) render();
      syncHeaderButtons();
      let message = '';
      if (res.added || res.moved) message = '已设为下一首播放';
      else if (res.alreadyCurrent) message = '当前正在播放该曲目';
      else if (res.alreadyNext) message = '已经是下一首了';
      if (message && typeof globalThis.showToast === 'function') globalThis.showToast(message);
      return { ...res, message };
    };
  }

  /* ---- 点击：播放 / 收藏 / 加入歌单 / 删除（拖拽结束不算点击） ---- */
  listEl.addEventListener('click', (e) => {
    if (e.target.closest('#plmUndoClearBtn')) {
      e.stopPropagation();
      restoreClearedQueue();
      return;
    }
    if (e.target.closest('#plmResetFilterBtn')) {
      e.stopPropagation();
      setFilterQuery('');
      return;
    }
    if (lastWasDrag) return;
    if (drag && drag.moved) return;
    const pl = getPlaylist();
    const cur = globalThis.currentTrackIndex;
    const saveBtn = e.target.closest('[data-savepl]');
    if (saveBtn) {
      e.stopPropagation();
      const tr = pl[+saveBtn.dataset.savepl];
      if (!tr) return;
      openAddToPlaylist({
        title: tr.title || tr.song || tr.name || '', artist: tr.artist || tr.singer || '', cover: tr.cover || '',
        source: tr.source || '', id: String(tr.id != null ? tr.id : ''), mid: tr.mid || ''
      }, makeSongKey(tr));
      return;
    }
    const favBtn = e.target.closest('[data-fav]');
    if (favBtn) { e.stopPropagation(); toggleFav(pl[+favBtn.dataset.fav]); return; }
    const delBtn = e.target.closest('[data-del]');
    if (delBtn) {
      e.stopPropagation();
      const idx = +delBtn.dataset.del;
      pl.splice(idx, 1);
      if (cur > idx) globalThis.currentTrackIndex = cur - 1;
      else if (cur === idx) { if (pl.length) { globalThis.currentTrackIndex = Math.min(idx, pl.length - 1); loadPlaylistTrack(globalThis.currentTrackIndex); } else globalThis.currentTrackIndex = 0; }
      render();
      if (!pl.length) close();
      return;
    }
    /* data-play 已放到整行根节点：点封面/序号/空白区都能播放 */
    const info = e.target.closest('[data-play]');
    if (info) {
      const i = +info.dataset.play;
      if (i !== cur) loadPlaylistTrack(i);
      else if (audio && (audio.paused || audio.ended)) {
        if (audio.ended) audio.currentTime = 0;
        audio.play().catch((err) => logCatch('playlistManager', err));
      }
    }
  });

  if (audio) registerAudioListener('play', () => { if (isOpen()) render(); });
  if (typeof window !== 'undefined') {
    window.addEventListener('aria:roaming-updated', () => { if (isOpen()) render(); });
  }
})();
