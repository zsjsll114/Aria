/* ============================================================
 * 258-rankings.js — 手写分片：音乐榜单 / 最近播放 / 播放统计 / EQ 分享码 / 通用毛玻璃输入弹窗 / 歌单批量下载·合并
 * 榜单交互：
 *   ① 弹窗与搜索一致（search-modal 640 毛玻璃），顶部 .source-toggle 三源切换
 *   ② 榜单列表 = 封面宫格（每榜一张方形封面卡）；点击进入该榜
 *   ③ 榜内歌曲 = 普通歌单样式（.result-item 行式列表，从上到下）
 * 最近播放 = 子歌单样式（同样是歌单行式，最近到最久）。
 * 数据统一走服务端 /api/rank/*（超时/UA/Referer 可控，酷狗自动剥 HTML 裹 JSON）。
 * ============================================================ */
import { cleanKugouSongMeta, escapeHtml as esc } from '../utils/formatters.js';
import { audio } from './20-lyrics-render.js';
import { loadOnlineSong, fetchPlayUrlForPreload } from './175-track-index-online.js';
import { loadPlaylistTrack, openAddToPlaylist } from './135-crossfade.js';
import { setHint, getFavoriteKeySet, makeSongKey, toggleFavCore } from './120-search-results.js';
import { getPlaylists, savePlaylists, renderPlaylistsView } from './130-playlists.js';
import { dayRecommend, selfhostEnabled } from './selfhost-runtime.js';
import { logWarn, logCatch } from '../services/log.js';
import { applyEqGains, buildEqBands, buildEqPresets } from './90-eq.js'; // EQ 分享码导入（90-eq 不 import 258，无环）
import { platformKeyOf } from '../services/playSource.js'; // 平台规范名：历史去重与取链分支共用一份表
import { titleOf, artistOf } from '../services/lyricIndex.js'; // title/song/name 与 artist/singer 字段归一
import { buildCollectionQueue, enqueueTrack, insertNextAndPlay } from '../core/playlistQueue.js';
import { rerankByFreshness } from '../utils/recencyWeight.js';
import { applyPlayTick, createTickTracker, resetTickForTrack } from '../core/listenStatsReport.js';
import { loadStoredStats, saveStoredStats, openListenStatsOverlay, closeListenStatsOverlay } from './256-listen-stats.js';
import { collectCoverUrls, preloadImages, registerRoutePrewarmer } from '../services/hubPreloader.js';
import { sourceTabInnerHtml } from '../utils/platformIcons.js';
import { bindUniversalSleeveEffects, enhanceDetailContainer, mountUniversalGalleryControls, patchDetailContainerSongs } from '../ui/playlistDetailShell.js';
import { collectItemCovers, galleryThumbnail, loadSongViewPrefs, rankGridCover, pickDeterministicRgb, rgbTupleToCssVar } from '../core/playlistGallery.js';
import { buildZipBlob, sanitizeZipEntryName } from '../utils/zipStore.js';

const $ = (id) => typeof document !== 'undefined' ? document.getElementById(id) : null;

/* ================= 骨架屏（统一规范） =================
   Aria.__skeleton 定义在 005-skeleton.js（最早加载），样式在 rankings.css：
   __skeleton('cards', n) → 宫格卡骨架；__skeleton('list', n) → 列表行骨架；
   __skeleton('lyrics', n) → 歌词区骨架。本分片仅消费，不再重复定义。
   ★ 已统一改用带时序的 Aria.skeleton.load(el, kind, n)（延迟显示，快响应不闪骨架）；
     本文件仅第 199 行例外——那里骨架与固定行 mineEntry() 是拼接的，
     load() 的 prefix 选项虽支持，但紧随其后要 querySelector 绑事件，行为不同故暂留。 */

/* ================= 通用 fetch（带超时；本地 /api/ 直连，其余走 /proxy） ================= */
async function fetchJson(url, timeoutMs = 12000, raw = false) {
    const ctl = new AbortController();
    const tid = setTimeout(() => ctl.abort(), timeoutMs);
    try {
        const useProxy = !/^https?:\/\/localhost|\/api\//.test(url);
        const finalUrl = useProxy ? `/proxy?url=${encodeURIComponent(url)}` : url;
        const res = await fetch(finalUrl, { signal: ctl.signal });
        const text = await res.text();
        return raw ? text : (() => { try { return JSON.parse(text); } catch { return null; } })();
    } catch {
        return null;
    } finally {
        clearTimeout(tid);
    }
}

/* ============================================================
 * 一、通用毛玻璃输入弹窗 / 列表选择弹窗
 *
 * ★ 2026-10-05（P3-a）：这两个函数的**实现在 021-aria-dialog.js**，此处不再定义。
 *   原先这里把 showGlassPrompt 又定义了一遍：本分片（258）晚于 021 求值，
 *   等于把 021 的 Promise 版**同名覆盖**成"返回 DOM 元素"的版本 —— 于是
 *   200-settings-panel.js 的 `await window.showGlassPrompt(...)` 拿到的是元素，
 *   applyAutoEqText 收到 "[object HTMLDivElement]"，AutoEQ 导入静默失效
 *   （不报错，只提示"未识别到任何滤波器"）。
 *   现在实现只有一份，且同时支持 Promise 与 onSubmit/onPick 回调形态，
 *   所以下方 importEqShareCode / 合并歌单两处回调式调用点无需改动。
 *   静态棘轮：tests/js/test_overlay_contract.js 只允许 021 定义这四个入口。
 * ============================================================ */

/* ============================================================
 * 二、榜单逻辑（榜宫格 → 榜内歌单列表）
 * ============================================================ */
let rankState = {
    src: 'qq', boards: [], boardIdx: -1,
    view: 'boards',   // 'boards' | 'songs' | 'daily'
    daily: false,     // 是否每日推荐视图（返回键应关闭弹窗而非回榜单）
    loading: false
};

/* ================= 榜单音源顺序与切换按钮渲染 ================= */
/* 全站统一音源切换顺序：QQ音乐 → 网易云音乐 → 酷狗音乐（与搜索/收藏/热门歌单/设置页完全一致）。
   ⚠ 不隐藏任何音源，也不按自建开关动态打乱位置，保证跨页面肌肉记忆稳定。 */
const RANK_SRC_ORDER = ['qq', 'netease', 'kugou'];
const RANK_SRC_LABEL = { qq: 'QQ音乐', netease: '网易云音乐', kugou: '酷狗音乐' };

function orderedRankSources() {
    return [...RANK_SRC_ORDER];
}

/* 弹窗左上角标题：随视图切换（此前是写死的「榜单」，导致每日推荐页标题错成"榜单"）。
   榜单宫格 → 「榜单」；每日推荐 → 「每日推荐」 */
function setRankPageTitle(text) {
    const t = $('rankPageTitle');
    if (t && text) t.textContent = text;
}

/* 重建或就地更新音源切换按钮（复用既有按钮节点以保留胶囊滑块流畅过渡） */
function renderRankTabs(activeSrc) {
    const rt = $('rankTabs');
    if (!rt) return;
    rt.style.display = '';
    const order = orderedRankSources();
    const existing = Array.from(rt.querySelectorAll('.source-btn[data-rsrc]'));
    const sameOrder = existing.length === order.length
        && existing.every((b, idx) => b.dataset.rsrc === order[idx]);
    if (sameOrder) {
        existing.forEach((b) => {
            b.classList.toggle('active', b.dataset.rsrc === activeSrc);
            if (!b.querySelector('.aria-src-ico')) {
                b.innerHTML = sourceTabInnerHtml(b.dataset.rsrc || '', RANK_SRC_LABEL[b.dataset.rsrc || ''] || '');
            }
        });
        return;
    }
    rt.innerHTML = order
        .map(s => `<button class="source-btn${s === activeSrc ? ' active' : ''}" data-rsrc="${esc(s)}">${sourceTabInnerHtml(s, RANK_SRC_LABEL[s])}</button>`)
        .join('');
}

function openRankings() {
    const ov = $('rankingsOverlay');
    if (!ov) return;
    /* ★ 独占显示：先关掉其它弹窗（歌单/搜索/收藏/添加到歌单/毛玻璃对话框）。
       原因：这些弹窗与榜单同为全屏层，且毛玻璃对话框 z-index 2400 高于榜单的 1000——
       一旦叠加，榜单顶部的音源按钮坐标会被上层元素吃掉，真实鼠标点击静默失效
       （实测：歌单弹窗与榜单同屏时，点「酷狗音乐」前后 active 都停在 qq）。 */
    ['playlistsOverlay', 'searchOverlay', 'favoritesOverlay', 'addToPlaylistOverlay']
        .forEach(id => document.getElementById(id)?.classList.remove('visible'));
    document.querySelectorAll('.aria-dialog-overlay')
        .forEach(el => { try { el.remove(); } catch { /* ignore */ } });
    /* ★ 榜单页 = 可切换音源的榜单宫格。
       三平台热门聚合（约 120 首）**不再占用榜单页**——那是「每日推荐」的内容；
       原先 openAggregatedDaily() 会把 rankTabs 整行 display:none，
       导致「没有音源切换按钮 / 关闭按钮跑到左上角 / 没有标题」三连症状。 */
    rankState.daily = false;
    setRankPageTitle('榜单');
    renderRankTabs(rankState.src);
    ov.classList.add('visible');
    loadRankSource(rankState.src);
}
function closeRankings() { $('rankingsOverlay')?.classList.remove('visible'); }

/* ★ 三平台日推聚合视图（进入榜单页面的默认内容）：
   并行拉取网易云/QQ/酷狗日推，合并所有有内容的平台列表（跨平台一个大列表，可直接播放）；
   全部平台都拿不到 → 回退热门榜单宫格 */
/* 三平台热门聚合（约 120 首，QQ→酷狗→网易云 优先）的**榜单页视图**。
   ⚠ 当前无入口，属于有意保留：
   · 它的职责（"刚启动应用时装进播放队列的开篇歌单"）现在由
     `180-boot-config.js pickPlatformStartQueue()` 承担——那才是正主；
   · 榜单页按用户要求改为「可切源的榜单宫格」，不再显示聚合（原先由 openRankings 调用，
     而它会 display:none 掉 rankTabs，导致"没有音源切换按钮/关闭按钮跑到左上角"）。
   保留本函数以备将来需要"聚合列表视图"（例如接给「每日推荐」按钮）。
   eslint-disable 仅为保持 warning 基线，不是遗漏。 */
// eslint-disable-next-line no-unused-vars
async function openAggregatedDaily() {
    const ov = $('rankingsOverlay');
    const listEl = $('rankList');
    if (!ov || !listEl) return;
    rankState.view = 'daily'; rankState.daily = true;
    /* 聚合视图：隐藏返回键、chips 与三平台 tab（回退榜单时 loadRankSource 会全套恢复） */
    if ($('rankNav')) { $('rankNav').hidden = true; $('rankNav').style.display = 'none'; }
    if ($('rankChips')) $('rankChips').hidden = true;
    if ($('rankTabs')) $('rankTabs').style.display = 'none';
    if ($('rankNavTitle')) $('rankNavTitle').textContent = '每日推荐';
    if ($('rankNavCount')) $('rankNavCount').textContent = '';
    resetRankScroll();
    songSkeletonFor(listEl, 6);

    /* 三平台并行拉取，单平台失败/为空只影响该平台，不拖垮整体 */
    const results = await Promise.all(
        dailySrcOrder.map(src => dayRecommend(src)
            .then(r => ({ src, r }))
            .catch(e => ({ src, r: { ok: false, err: (e && e.message) || '网络异常' } })))
    );
    const merged = [];
    const seenDaily = new Set();
    for (const { r } of results) {
        if (r && r.ok && Array.isArray(r.list) && r.list.length) {
            for (const s of r.list) {
                const t = String(s.name || s.title || s.song || '').toLowerCase().replace(/\(.*?\)|（.*?）|\[.*?\]|【.*?】/g, '').replace(/[\s\-_.,!?;:'"·，。！？、]+/g, '');
                const a = String(s.singer || s.artist || '').split(/\s*(?:\/|、|,|&)\s*/)[0].toLowerCase().replace(/[\s\-_.,!?;:'"·，。！？、]+/g, '');
                const sig = t ? `${t}|${a}` : '';
                if (sig && seenDaily.has(sig)) continue;
                if (sig) seenDaily.add(sig);
                merged.push(s);
            }
        }
    }
    if (merged.length) {
        const okSrcs = results
            .filter(x => x.r && x.r.ok && Array.isArray(x.r.list) && x.r.list.length)
            .map(x => DAILY_SRC_LABEL[x.src] || x.src);
        if ($('rankNavCount')) $('rankNavCount').textContent = `${merged.length} 首`;
        renderSongs(merged.map(toPlayItem));
        if (typeof setHint === 'function') setHint(`每日推荐：${okSrcs.join(' + ')} 已合并`);
        return;
    }
    /* ★ 三个平台都没有日推 → 回退热门榜单宫格 */
    logWarn('rankings', `[Daily] 三平台日推均不可用（${results.map(x => x.src + '=' + ((x.r && x.r.err) || (x.r && x.r.ok ? 'empty' : 'fail'))).join('，')}），回退热门榜单`);
    if (typeof setHint === 'function') setHint('日推不可用（三平台未启用或离线）；已登录平台可在 设置 → 自建服务 开启');
    rankState.daily = false;   /* 榜单内返回键应回宫格而非关闭弹窗 */
    const rt2 = $('rankTabs');
    if (rt2) rt2.style.display = '';   /* ★ 恢复三源切换栏（聚合期间被隐藏），loadRankSource 会重建其内容 */
    loadRankSource(rankState.src);
}

/* ============================================================
 * ★ 歌单弹窗默认视图：三平台日推聚合（135 openPlaylists 优先调用）
 *   进入歌单页直接看日推大列表；三平台都没有日推 → 打开热门榜单。
 *   顶部保留「我的歌单」入口，可随时回本地歌单列表。
 * ============================================================ */
globalThis.Aria.__openDefaultPlaylistView = async function () {
    const listEl = $('playlistsList');
    const titleEl = $('playlistsTitle');
    const backBtn = $('playlistBackBtn');
    if (!listEl) return false;
    if (titleEl) titleEl.textContent = '每日推荐';
    if (backBtn) backBtn.classList.remove('visible');   /* 聚合视图用「我的歌单」入口卡片替代返回键 */
    if (typeof Aria !== 'undefined') Aria.__playlistBackHook = null;
    if (typeof window.resetListScroll === 'function') window.resetListScroll();   /* 歌单面板滚动复位 */

    const mineEntry = () => `<div class="playlist-item" id="dailyBackToMine" style="cursor:pointer;">
        <div class="playlist-cover"><span class="playlist-cover-fallback"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 5h12a3 3 0 0 1 3 3v11"></path><path d="M3 5v14h12a3 3 0 0 0 3-3V5"></path></svg></span></div>
        <div class="playlist-info"><div class="playlist-name">我的歌单</div><div class="playlist-meta">本地创建/收藏的歌单 · 点击进入</div></div>
    </div>`;
    Aria.__clearSongView?.(listEl, false);
    if (Aria.skeleton) {
        Aria.skeleton.load(listEl, 'list', 6, {
            prefix: mineEntry(),
            showIndex: false,
            showHead: true,
            showMeta: true,
            onShow: () => {
                const r = listEl.querySelector('#dailyBackToMine');
                if (r) r.onclick = () => renderPlaylistsView();
            },
        });
    } else {
        listEl.innerHTML = mineEntry() + (Aria.__skeleton ? Aria.__skeleton('list', 6, { showIndex: false, showHead: true, showMeta: true }) : '<div class="empty-hint">加载中...</div>');
    }
    const mineRow = listEl.querySelector('#dailyBackToMine');
    if (mineRow) mineRow.onclick = () => renderPlaylistsView();

    /* 三平台并行拉取日推，合并所有有内容的平台 */
    const results = await Promise.all(
        dailySrcOrder.map(src => dayRecommend(src)
            .then(r => ({ src, r }))
            .catch(e => ({ src, r: { ok: false, err: (e && e.message) || '网络异常' } })))
    );
    const merged = [];
    const seenDaily2 = new Set();
    for (const { r } of results) {
        if (r && r.ok && Array.isArray(r.list) && r.list.length) {
            for (const s of r.list) {
                const t = String(s.name || s.title || s.song || '').toLowerCase().replace(/\(.*?\)|（.*?）|\[.*?\]|【.*?】/g, '').replace(/[\s\-_.,!?;:'"·，。！？、]+/g, '');
                const a = String(s.singer || s.artist || '').split(/\s*(?:\/|、|,|&)\s*/)[0].toLowerCase().replace(/[\s\-_.,!?;:'"·，。！？、]+/g, '');
                const sig = t ? `${t}|${a}` : '';
                if (sig && seenDaily2.has(sig)) continue;
                if (sig) seenDaily2.add(sig);
                merged.push(toPlayItem(s));
            }
        }
    }
    if (merged.length) {
        const freshMerged = rerankByFreshness(merged, { deterministic: true });
        renderDailyRowsInto(listEl, mineEntry(), freshMerged);
        const okSrcs = results.filter(x => x.r && x.r.ok && Array.isArray(x.r.list) && x.r.list.length)
            .map(x => DAILY_SRC_LABEL[x.src] || x.src);
        if (typeof setHint === 'function') setHint(`每日推荐：${okSrcs.join(' + ')} 已合并`);
        return true;
    }
    /* ★ 三平台都没有日推 → 直接打开热门榜单 */
    logWarn('rankings', `[Daily] 歌单默认视图：三平台日推均不可用（${results.map(x => x.src + '=' + ((x.r && x.r.err) || (x.r && x.r.ok ? 'empty' : 'fail'))).join('，')}）→ 热门榜单`);
    Aria.__clearSongView?.(listEl, false);
    listEl.innerHTML = mineEntry() + `<div class="rank-error" style="margin:18px 6px;">今日日推暂时不可用（三平台未启用或服务离线）<br><span style="font-size:11px;opacity:.75">已自动为你打开热门榜单</span><br><span style="font-size:11px;opacity:.75">登录了却不显示？到 设置 → 自建服务 打开对应平台开关</span></div>`;
    const mineRow2 = listEl.querySelector('#dailyBackToMine');
    if (mineRow2) mineRow2.onclick = () => renderPlaylistsView();
    openRankings();   /* 榜单弹窗默认聚合→无日推→榜单宫格，与歌单弹窗同屏覆盖展示 */
    return false;
};

function sourceBadgeText(src) {
    return ({ tencent: 'QQ音乐', qq: 'QQ音乐', kugou: '酷狗', netease: '网易云', kuwo: '酷我', local: '本地' })[src] || (src ? String(src) : '在线');
}

function formatTrackTimeSec(sec) {
    const n = Number(sec);
    if (!Number.isFinite(n) || n <= 0) return '';
    const s = n > 1000 ? Math.round(n / 1000) : Math.round(n);
    const mm = Math.floor(s / 60);
    const ss = s % 60;
    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

/* 在歌单面板渲染日推行列表（复用排行行样式；可播放全部/单曲/收藏） */
function renderDailyRowsInto(listEl, mineEntryHtml, songs) {
    const favs = getFavoriteKeySet();
    const playAllRow = `
        <div class="rank-list-head">
            <div class="rank-playall" id="dailyRowPlayAll">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"></path></svg>播放全部
            </div>
            <span class="rank-head-meta">${songs.length} 首今日精选</span>
        </div>`;
    let rows = '';
    songs.forEach((s, i) => {
        /* 标题/歌手走归一函数：自建服务返回的条目只有 name/artist，
           原先写死 s.song 会让整行日推渲染成空标题（看起来就是「点了没反应」的前置症状）。 */
        const name = esc(titleOf(s)), singer = esc(artistOf(s));
        const cover = s.cover || '';
        const srcBadge = esc(sourceBadgeText(s.source));
        const durText = esc(formatTrackTimeSec(s.interval || s.duration));
        const isFav = favs.has(makeSongKey(s));
        const coverHtml = cover
            ? `<img class="result-cover" src="${esc(cover)}" alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">`
            : `<div class="result-cover" style="display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,0.1);"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="rgba(255,255,255,0.4)" stroke-width="2"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg></div>`;
        rows += `<div class="result-item" data-i="${i}">
            ${coverHtml}
            <div class="result-info">
                <div class="result-title">${name}</div>
                <div class="result-artist">${singer}</div>
            </div>
            <div class="result-meta-col"><span class="result-meta-badge">${srcBadge}</span>${durText ? `<span>${durText}</span>` : ''}</div>
            <div class="result-actions">
                <button class="result-action-btn" data-action="playnext-daily" data-i="${i}" title="下一首播放">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4l8 5-8 5V4z"></path><line x1="15" y1="6" x2="21" y2="6"></line><line x1="15" y1="12" x2="21" y2="12"></line><line x1="5" y1="18" x2="21" y2="18"></line></svg>
                </button>
                <button class="result-action-btn" data-action="addnow-daily" data-i="${i}" title="加入当前播放">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5v14l11-7z"></path></svg>
                </button>
                <button class="result-action-btn ${isFav ? 'active-fav' : ''}" data-action="fav-daily" data-i="${i}" title="${isFav ? '取消收藏' : '收藏'}">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"></path></svg>
                </button>
            </div>
        </div>`;
    });
    listEl.innerHTML = mineEntryHtml + playAllRow + rows;
    preloadImages(collectCoverUrls(songs, 20), { limit: 20 });
    Aria.__mountSongView?.(listEl);
    listEl.classList.remove('pl-uni-aura-host');
    enhanceDetailContainer(listEl, {
        title: '每日推荐',
        badge: '今日精选',
        songs,
        cover: (songs.find(s => s && s.cover) || {}).cover || '',
        afterSelector: '#dailyBackToMine',
    });
    const mineRow = listEl.querySelector('#dailyBackToMine');
    if (mineRow) mineRow.onclick = () => renderPlaylistsView();
    const playAll = listEl.querySelector('#dailyRowPlayAll');
    if (playAll) playAll.onclick = () => playAllRankSongs(songs);
    listEl.querySelectorAll('.result-item').forEach(el => {
        /* 与榜单行同一个入口：playRankSong 才会做酷狗缺标识的提示 + 记最近播放，
           直接调 loadOnlineSong 会让日推和榜单行为不一致（日推点完不进历史）。 */
        el.onclick = (e) => { if (e.target.closest('.result-action-btn')) return; playRankSong(songs[Number(el.dataset.i)]); };
    });
    listEl.querySelectorAll('.result-action-btn[data-action="playnext-daily"]').forEach(btn => {
        btn.onclick = (e) => {
            e.stopPropagation();
            const item = songs[Number(btn.dataset.i)];
            playNextRankSong(item, item && item.source);
        };
    });
    listEl.querySelectorAll('.result-action-btn[data-action="addnow-daily"]').forEach(btn => {
        btn.onclick = (e) => { e.stopPropagation(); addNowRankSong(songs[Number(btn.dataset.i)]); };
    });
    listEl.querySelectorAll('.result-action-btn[data-action="fav-daily"]').forEach(btn => {
        btn.onclick = (e) => { e.stopPropagation(); toggleRankFav(songs[Number(btn.dataset.i)], btn); };
    });
}

/* ============================================================
 * ★ 供启动流程调用：各平台「热歌榜」前 N 首合并（未登录/无日推时的开篇歌单）
 *   取 QQ / 酷狗 / 网易云各自热歌（无"热歌"则取首个）榜单前 N 首，
 *   统一为 {title, artist, cover, source, id} 可播放队列。
 * @returns {Promise<Array>} 最多 cap × 3 首（每平台最多 cap）
 * ============================================================ */
globalThis.Aria.__fetchHotBoardQueue = async function (cap = 30) {
    const queue = [];
    const pushTrack = (x) => {
        if (!x) return;
        const id = x.id !== undefined && x.id !== null && x.id !== '' ? String(x.id) : (x.mid || x.songmid || '');
        if (!id) return;
        queue.push({ title: x.song || x.title || x.name || '未知歌曲', artist: x.singer || x.artist || x.author || '', cover: x.cover || '', source: x.source || '', id, mid: x.mid || '' });
    };
    /* QQ：热歌/飙升榜优先，否则首个榜 */
    try {
        const j = await fetchJson('/api/rank/qq', 25000);
        const groups = (j && j.code === 0 && j.data && Array.isArray(j.data.group)) ? j.data.group : [];
        const all = [];
        groups.forEach(g => (g.toplist || []).forEach(t => all.push({ key: t.topId, name: t.title || '' })));
        const pick = all.find(b => /热歌|飙升/.test(b.name)) || all[0];
        if (pick) {
            const d = await fetchJson(`/api/rank/qq?id=${encodeURIComponent(pick.key)}`, 30000);
            const data = (d && d.code === 0 && Array.isArray(d.data)) ? d.data : null;
            if (data) data.slice(0, cap).forEach(s => pushTrack({ ...s, source: s.source || 'qq' }));
        }
    } catch { /* 单平台失败不拖垮整体 */ }
    /* 酷狗：热歌/飙升榜优先，否则首个榜 */
    try {
        const obj = await fetchJson('/api/rank/kugou', 40000);
        const info = (obj && obj.data && Array.isArray(obj.data.info)) ? obj.data.info : [];
        const pick = info.find(b => /热歌|飙升/.test(b.rankname || '')) || info[0];
        if (pick && pick.rankid) {
            const d = await fetchJson(`/api/rank/kugou?id=${encodeURIComponent(pick.rankid)}`, 45000);
            const data = (d && d.code === 0 && Array.isArray(d.data) && d.data.length) ? d.data : null;
            if (data) data.slice(0, cap).forEach(s => pushTrack({ ...normalizeRankSong(s, 'kugou') }));
        }
    } catch { /* 忽略 */ }
    /* 网易云：热歌榜优先，否则首个榜 */
    try {
        const j = await fetchJson('/api/rank/ncm', 35000);
        const raw = (j && j.code === 0 && Array.isArray(j.data)) ? j.data
            : ((j && j.code === 0 && j.data && Array.isArray(j.data.data)) ? j.data.data : null);
        const pick = (raw || []).find(b => /热歌/.test(b.name || '')) || (raw && raw[0]);
        if (pick && pick.id) {
            const d = await fetchJson(`/api/rank/ncm?id=${encodeURIComponent(pick.id)}`, 30000);
            const data = (d && d.code === 0 && Array.isArray(d.data)) ? d.data : null;
            if (data) data.slice(0, cap).forEach(t => pushTrack({
                song: t.name || '', singer: Array.isArray(t.ar) ? t.ar.map(a => a.name).join(' / ') : (t.artistName || ''),
                cover: (t.al && (t.al.picUrl || t.al.url)) || '', id: t.id, source: 'netease'
            }));
        }
    } catch { /* 忽略 */ }
    return queue.slice(0, cap * 3);
};

/* 每日推荐：分栏（QQ音乐 / 网易云音乐 / 酷狗音乐，与全站音源栏顺序一致）。 */
const dailySrcOrder = ['qq', 'netease', 'kugou'];
const DAILY_SRC_LABEL = { netease: '网易云音乐', qq: 'QQ音乐', kugou: '酷狗音乐' };
const DAILY_CACHE_TTL_MS = 300000;
const dailyState = { src: 'netease', cache: {}, cacheAt: {}, inFlight: {} };
let dailyRequestSeq = 0;
let lastDailyRenderSig = '';

function dailyListSignature(src, list) {
    if (!Array.isArray(list) || !list.length) return '';
    const head = list[0] || {};
    const tail = list[list.length - 1] || {};
    return `daily|${src}|${list.length}|${head.id || head.mid || head.hash || head.name || ''}|${tail.id || tail.mid || tail.hash || ''}|${Aria.__songView || ''}`;
}

function fetchDailySourceDedup(src) {
    if (dailyState.inFlight[src]) return dailyState.inFlight[src];
    const p = dayRecommend(src)
        .then((res) => {
            if (res && res.ok && Array.isArray(res.list) && res.list.length) {
                dailyState.cache[src] = res.list;
                dailyState.cacheAt[src] = Date.now();
            }
            return res;
        })
        .finally(() => {
            if (dailyState.inFlight[src] === p) delete dailyState.inFlight[src];
        });
    dailyState.inFlight[src] = p;
    return p;
}

const dailyScrollBySrc = new Map();
const rankScrollBySrc = new Map();
let rankPendingSourceFx = false;
let rankPrevCovers = [];

function renderDailyTracks(list, srcOverride, opts = {}) {
    if (!Array.isArray(list) || !list.length) return;
    const src = srcOverride || dailyState.src;
    const listEl = $('rankList');
    const ranked = opts.preRanked ? list : rerankByFreshness(list, { deterministic: true });
    const sig = dailyListSignature(src, ranked);
    if ($('rankNavCount')) $('rankNavCount').textContent = `${ranked.length} 首`;
    const isSourceFx = Boolean(opts.sourceSwitch);
    const prevCovers = opts.prevCovers || [];
    if (listEl && sig && lastDailyRenderSig === sig && listEl.querySelector('.result-item, .pl-song-sleeve-card')) {
        if (isSourceFx) {
            const hasSaved = dailyScrollBySrc.has(src);
            Aria.inkImage?.scrollToMatch?.(listEl, { savedTop: dailyScrollBySrc.get(src) || 0, hasSaved, preferPlaying: !hasSaved, fromTop: opts.fromTop });
        }
        return;
    }
    // 推荐数据首次返回也可以复用旧音源的卡片，封面下载无需重建整张列表。
    const cardUpdates = isSourceFx && Aria.inkImage?.replayContainer
        ? new Map() : null;
    renderSongs(ranked.map(toPlayItem), { skipScrollReset: isSourceFx, sourceSwitch: isSourceFx, cardUpdates });
    lastDailyRenderSig = sig;
    if (!isSourceFx) Aria.inkImage?.warmRipple?.();
    if (listEl && isSourceFx) {
        const hasSaved = dailyScrollBySrc.has(src);
        const savedTop = dailyScrollBySrc.get(src) || 0;
        Aria.inkImage?.replayContainer?.(listEl, { max: 20, prevCovers, savedTop, preloadAll: true, cardUpdates });
        Aria.inkImage?.scrollToMatch?.(listEl, { savedTop, hasSaved, preferPlaying: !hasSaved, fromTop: opts.fromTop });
    }
}

async function openDailyRecommend(overSrc) {
    const ov = $('rankingsOverlay');
    if (!ov) return;
    /* ★ 事件监听直接挂 openDailyRecommend 时，overSrc 会拿到 PointerEvent 对象——
       必须只接受字符串音源，否则 dailyState.src 被污染成事件对象，
       报错文案会拼出 "[object PointerEvent]" */
    const src = (typeof overSrc === 'string' && overSrc) || dailyState.src || 'netease';
    dailyState.src = src;
    ov.classList.add('visible');
    rankState.view = 'daily'; rankState.daily = true;
    setRankPageTitle('每日推荐');   /* 标题跟随视图，避免显示成"榜单" */
    /* 每日推荐：无需返回键与 chips —— 隐藏 rankNav(back) 与 rankChips */
    if ($('rankNav')) { $('rankNav').hidden = true; $('rankNav').style.display = 'none'; }
    if ($('rankChips')) $('rankChips').hidden = true;
    /* 三平台 tab 渲染进 rankTabs 区域（仅用于日推，点按切源） */
    const rt = $('rankTabs');
    if (rt) {
        rt.style.display = '';
        const existingDaily = Array.from(rt.querySelectorAll('.source-btn[data-daily]'));
        const sameDaily = existingDaily.length === dailySrcOrder.length
            && existingDaily.every((b, idx) => b.dataset.daily === dailySrcOrder[idx]);
        if (sameDaily) {
            existingDaily.forEach((b) => {
                b.classList.toggle('active', b.dataset.daily === dailyState.src);
                if (!b.querySelector('.aria-src-ico')) {
                    b.innerHTML = sourceTabInnerHtml(b.dataset.daily || '', DAILY_SRC_LABEL[b.dataset.daily || ''] || '');
                }
            });
        } else {
            rt.innerHTML = dailySrcOrder.map(s => `<button class="source-btn${s === dailyState.src ? ' active' : ''}" data-daily="${esc(s)}">${sourceTabInnerHtml(s, DAILY_SRC_LABEL[s])}</button>`).join('');
            rt.querySelectorAll('.source-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    const s = btn.dataset.daily;
                    if (s === dailyState.src) return;
                    const listEl = $('rankList');
                    const fromTop = listEl?.scrollTop || 0;
                    let prevCovers = [];
                    if (listEl && lastDailyRenderSig) {
                        dailyScrollBySrc.set(dailyState.src, fromTop);
                        const cap = dailyScrollBySrc.get(s) > 16 ? 120 : 20;
                        prevCovers = Aria.inkImage?.capturePrevCovers?.(listEl, cap) || [];
                    }
                    dailyState.src = s;
                    rt.querySelectorAll('.source-btn').forEach(b => b.classList.toggle('active', b.dataset.daily === s));
                    loadDailyList(listEl, { sourceSwitch: true, fromTop, prevCovers });
                });
            });
        }
    }
    if ($('rankNavTitle')) $('rankNavTitle').textContent = '每日推荐';
    loadDailyList($('rankList'));
}

/* ★ 日推 / 榜单详情 / 歌单曲目统一走 enhanceDetailContainer，骨架必须精准匹配
   「Hero 大封面(136×136) + 筛选条 + aria_song_gallery_prefs_v1 当前视图（列表/晶格/展台/经典）」，
   否则加载完成会整块下跳 ~190px 且卡片尺寸完全对不上（用户反馈）。 */
function songSkeletonFor(el, n, opts = {}) {
    if (el.classList.contains('song-grid-view')) el.classList.remove('song-grid-view');
    Aria.skeleton.load(el, 'detail-songs', Math.max(6, Number(n) || 8), {
        showIndex: true,
        showMeta: true,
        ...(opts.immediate ? { immediate: true } : {}),
    });
}

async function loadDailyList(listEl, opts = {}) {
    if (!listEl) return;
    // 同一音源的请求仍合并。只有最后一次选中的标签能提交结果，含 A → B → A。
    const requestSeq = ++dailyRequestSeq;
    Aria.skeleton.cancel(listEl);
    const src = dailyState.src;
    const isSourceSwitch = Boolean(opts && opts.sourceSwitch);
    const lbl = DAILY_SRC_LABEL[src] || (typeof src === 'string' ? src : '') || '';
    const cached = dailyState.cache[src];
    const cachedAt = dailyState.cacheAt[src] || 0;
    const hasCached = Array.isArray(cached) && cached.length > 0;
    const isFresh = hasCached && (Date.now() - cachedAt) < DAILY_CACHE_TTL_MS;

    // 标签先上屏。请求与这一帧并行，慢请求返回后无需再等一帧。
    const tabFrame = isSourceSwitch && !document.hidden
        ? new Promise(resolve => requestAnimationFrame(resolve)) : null;
    if (hasCached) {
        if (tabFrame) {
            await tabFrame;
            if (requestSeq !== dailyRequestSeq || dailyState.src !== src || rankState.view !== 'daily') return;
        }
        /* ★ 必须先用与 renderDailyTracks 完全相同的 rerankByFreshness 计算签名，
           否则 raw cached 与 ranked 顺序不同导致 alreadyRendered 恒 false、重复整表重绘闪烁 */
        const rankedCached = rerankByFreshness(cached, { deterministic: true });
        const sig = dailyListSignature(src, rankedCached);
        const alreadyRendered = lastDailyRenderSig === sig && Boolean(listEl.querySelector('.result-item, .pl-song-sleeve-card'));
        if (!alreadyRendered) {
            if (!isSourceSwitch) resetRankScroll();
            renderDailyTracks(rankedCached, src, { ...opts, preRanked: true });
        } else {
            if ($('rankNavCount')) $('rankNavCount').textContent = `${rankedCached.length} 首`;
            if (isSourceSwitch) {
                const hasSaved = dailyScrollBySrc.has(src);
                Aria.inkImage?.scrollToMatch?.(listEl, { savedTop: dailyScrollBySrc.get(src) || 0, hasSaved, preferPlaying: !hasSaved, fromTop: opts.fromTop });
            }
        }
        if (isFresh) return;
    } else {
        if (!isSourceSwitch || opts.fromTop !== 0) resetRankScroll();
        else {
            cancelRankResetRaf();
            Aria.inkImage?.cancelScroll?.(listEl);
        }
        lastDailyRenderSig = '';
        lastRankRenderSig = '';
        // 快响应保留旧网格与拼贴，超过骨架等待时间才显示加载占位。
        songSkeletonFor(listEl, 8);
    }

    const res = await fetchDailySourceDedup(src);
    if (!hasCached && tabFrame) await tabFrame;
    if (requestSeq !== dailyRequestSeq || dailyState.src !== src || rankState.view !== 'daily') return;
    Aria.skeleton.cancel(listEl);
    if (!res || !res.ok) {
        if (!hasCached) {
            const how = `请到「设置 → 自建服务」启用「${lbl}」`;
            Aria.__clearSongView?.(listEl, false);
            lastDailyRenderSig = '';
            lastRankRenderSig = '';
            listEl.innerHTML = `<div class="rank-error">${esc((res && res.err) || '获取失败')}<br><span style="font-size:11px;opacity:.7">${esc(how)}</span></div>`;
        }
        return;
    }
    if (!res.list || !res.list.length) {
        if (!hasCached) {
            Aria.__clearSongView?.(listEl, false);
            lastDailyRenderSig = '';
            lastRankRenderSig = '';
            listEl.innerHTML = `<div class="rank-error">「${lbl}」今日暂无推荐歌曲${src === 'qq' ? '<br><span style="font-size:11px;opacity:.7">QQ 日推可能需要登录，可切到网易云音乐/酷狗</span>' : ''}</div>`;
        }
        return;
    }
    if (cached && Array.isArray(cached) && cached.length) {
        const freshSig = dailyListSignature(src, rerankByFreshness(res.list, { deterministic: true }));
        if (freshSig && freshSig === lastDailyRenderSig && listEl.querySelector('.result-item, .pl-song-sleeve-card')) return;
    }
    // 等待网络时用户可能滚动了旧网格，写入新内容前重新取一次当前位置。
    renderDailyTracks(res.list, src, hasCached ? {} : {
        sourceSwitch: isSourceSwitch, prevCovers: opts.prevCovers, fromTop: isSourceSwitch ? listEl.scrollTop : undefined,
    });
}

function setRankNav(show, title, count) {
    const nav = $('rankNav');
    const tt = $('rankNavTitle');
    const cc = $('rankNavCount');
    if (nav) { nav.hidden = !show; nav.style.display = show ? '' : 'none'; }
    if (tt) tt.textContent = title || '';
    if (cc) cc.textContent = count ? `${count} 首` : '';
}

/* ★ 榜单宫格与榜内歌曲共用同一个 #rankList 滚动容器：
   切换视图时必须重置滚动，否则进入榜内滚动后返回宫格位置被联动。 */
let _rankResetRaf = 0;
function resetRankScroll() {
    const listEl = $('rankList');
    if (!listEl) return;
    Aria.inkImage?.cancelScroll?.(listEl);
    if (_rankResetRaf) {
        try { cancelAnimationFrame(_rankResetRaf); } catch { /* ignore */ }
        _rankResetRaf = 0;
    }
    /* ★ 禁止在 DOM 写入后同步读取 scrollTop（会触发整页强制回流），直接写入并在 rAF 兜底归零 */
    listEl.scrollTop = 0;
    _rankResetRaf = requestAnimationFrame(() => {
        _rankResetRaf = 0;
        try { listEl.scrollTop = 0; } catch { /* ignore */ }
    });
}
function cancelRankResetRaf() {
    if (_rankResetRaf) {
        try { cancelAnimationFrame(_rankResetRaf); } catch { /* ignore */ }
        _rankResetRaf = 0;
    }
}

/* ★ 榜单不做持久缓存（用户反馈：命中缓存"先显示→滑一半变 skeleton→又出现"体验差）：
   每次进入统一 skeleton → 新鲜数据，不静默刷新也不复用旧列表 */
const RANK_CACHE_TTL_MS = 180000;
const rankBoardCache = {};
const rankBoardCacheAt = {};
const rankBoardInFlight = {};
let lastRankRenderSig = '';
let rankSeq = 0;

async function fetchRankBoardsForSource(src, opts = {}) {
    if (rankBoardInFlight[src]) return rankBoardInFlight[src];
    const job = (async () => {
        let boards = [];
        if (src === 'qq') {
            const j = await fetchJson('/api/rank/qq', 35000);
            const groups = (j && j.code === 0 && j.data && Array.isArray(j.data.group)) ? j.data.group : null;
            if (!groups) throw new Error('QQ 榜单接口不可用');
            groups.forEach(g => (g.toplist || []).forEach((t, ti) => {
                boards.push({
                    key: t.topId,
                    name: t.title || `榜 ${t.topId}`,
                    cover: (t.song && t.song[0] && t.song[0].cover) || t.cover || '',
                    listen: t.listen || 0,
                    songs: t.song || [],
                    _full: false,
                    hue: (g.groupId + ti) % 10
                });
            }));
            if (!boards.length) throw new Error('QQ 榜单为空');
        } else if (src === 'kugou') {
            const obj = await fetchJson('/api/rank/kugou', 40000);
            const info = (obj && obj.data && Array.isArray(obj.data.info)) ? obj.data.info : [];
            if (!info.length) throw new Error('酷狗榜单为空');
            info.forEach((it, i) => {
                const c = it.album_img_9 || it.banner_9 || it.img_9 || '';
                boards.push({
                    key: it.rankid,
                    name: it.rankname || '榜单',
                    cover: c ? String(c).replace('{size}', '400') : '',
                    songs: (it.songinfo || []).map(s => normalizeRankSong(s, 'kugou')),
                    playTimes: it.play_times || 0,
                    total: 0,
                    _full: false,
                    hue: i % 10
                });
            });
        } else {
            const j = await fetchJson('/api/rank/ncm', 35000);
            const raw = (j && j.code === 0 && Array.isArray(j.data)) ? j.data
                : ((j && j.code === 0 && j.data && Array.isArray(j.data.data)) ? j.data.data : null);
            const data = raw || [];
            if (!data || !data.length) throw new Error('网易云榜单接口不可用');
            data.forEach((it, i) => boards.push({ key: String(it.id), name: it.name || `榜 ${it.id}`, cover: it.cover || '', songs: null, _full: false, hue: i % 10, meta: it }));
        }
        rankBoardCache[src] = boards;
        rankBoardCacheAt[src] = Date.now();
        preloadImages(collectCoverUrls(boards, 24), { limit: 24, priority: Boolean(opts && opts.priority) });
        return boards;
    })();
    rankBoardInFlight[src] = job;
    try {
        return await job;
    } finally {
        if (rankBoardInFlight[src] === job) delete rankBoardInFlight[src];
    }
}

async function loadRankSource(src, force) {
    /* ★ 防止 src 被污染为 undefined（如点击残留 data-daily 按钮）：非法值一律回落 qq */
    if (!['qq', 'kugou', 'netease'].includes(src)) src = 'qq';
    const my = ++rankSeq;
    rankState.src = src;
    rankState.boards = [];
    rankState.boardIdx = -1;
    rankState.view = 'boards';
    setRankNav(false);
    $('rankChips').hidden = true;
    clearCachedBoardsView();
    renderRankTabs(src);
    const listEl = $('rankList');
    if (!listEl) return;

    const cached = rankBoardCache[src];
    const cachedAt = rankBoardCacheAt[src] || 0;
    if (!force && Array.isArray(cached) && cached.length && (Date.now() - cachedAt < RANK_CACHE_TTL_MS)) {
        rankState.boards = cached;
        const isFx = rankPendingSourceFx;
        const prevCovers = rankPrevCovers;
        renderBoards(false, { skipScrollReset: isFx });
        if (isFx) {
            rankPendingSourceFx = false;
            rankPrevCovers = [];
            cancelRankResetRaf();
            const hasSaved = rankScrollBySrc.has(src);
            const savedTop = rankScrollBySrc.get(src) || 0;
            Aria.inkImage?.replayContainer?.(listEl, { max: 24, prevCovers, savedTop, preloadAll: true });
            Aria.inkImage?.scrollToMatch?.(listEl, { savedTop, hasSaved, preferPlaying: false });
        }
        return;
    }

    lastRankRenderSig = '';
    lastDailyRenderSig = '';
    if (rankPendingSourceFx) resetRankScroll();
    Aria.skeleton.load(listEl, 'sleeve-cards', 12, { showUniBar: true, immediate: rankPendingSourceFx });

    try {
        const boards = await fetchRankBoardsForSource(src, { priority: true });
        if (my !== rankSeq) return;
        rankState.boards = boards;
        const isFx = rankPendingSourceFx;
        const prevCovers = rankPrevCovers;
        renderBoards(false, { skipScrollReset: isFx });
        if (isFx) {
            rankPendingSourceFx = false;
            rankPrevCovers = [];
            cancelRankResetRaf();
            const hasSaved = rankScrollBySrc.has(src);
            const savedTop = rankScrollBySrc.get(src) || 0;
            Aria.inkImage?.replayContainer?.(listEl, { max: 24, prevCovers, savedTop, preloadAll: true });
            Aria.inkImage?.scrollToMatch?.(listEl, { savedTop, hasSaved, preferPlaying: false });
        }
    } catch (err) {
        if (my !== rankSeq) return;
        Aria.__clearSongView?.(listEl, false);
        lastRankRenderSig = '';
        listEl.innerHTML = `<div class="rank-error">${esc((err && err.message) || '加载失败')}<br><button class="rank-retry" onclick="Aria.__rankRetry&&Aria.__rankRetry()">重试</button></div>`;
    }
}

/* ① 榜宫格 */
function renderBoards(preserveScroll, opts = {}) {
    rankState.view = 'boards';
    setRankNav(false);
    $('rankChips').hidden = true;
    const listEl = $('rankList');
    if (!listEl) return;
    const firstB = rankState.boards[0] || {};
    const lastB = rankState.boards[rankState.boards.length - 1] || {};
    const boardSig = `boards|${rankState.src}|${rankState.boards.length}|${firstB.key || ''}|${firstB.total || 0}|${lastB.key || ''}`;
    if (lastRankRenderSig === boardSig && listEl.querySelector('.rank-board-grid')) {
        if (!preserveScroll && !opts.skipScrollReset) resetRankScroll();
        return;
    }
    lastDailyRenderSig = '';
    /* ★ 静默刷新(preserveScroll)：保持用户当前滚动位置，后台换列表不打扰浏览；
       主动操作（切源/打开/返回）才回顶 */
    const savedTop = preserveScroll ? listEl.scrollTop : 0;
    if (!preserveScroll && !opts.skipScrollReset) resetRankScroll();
    Aria.__clearSongView?.(listEl, false);   /* 榜宫格视图不套用歌曲卡片布局 */
    const pal = ['#5b6b7f', '#7a6f8e', '#7d8a6a', '#8a6a6a', '#6a7f8e', '#8e7a6a', '#6a8e7f', '#8e6a7f', '#6f7f8e', '#7f8e6a'];
    const fmtBig = (n) => { n = Number(n) || 0; return n >= 100000000 ? (n / 100000000).toFixed(1).replace(/\.0$/, '') + '亿' : n >= 10000 ? (n / 10000).toFixed(1).replace(/\.0$/, '') + '万' : String(n); };
    const boardMeta = (b) => {
        /* ★ 榜单卡片不显示「预览 N 首」：酷狗列表接口只带 3 首预览(songinfo)、
           QQ 也只带 preview 数，会把百首大榜显示成"3 首"（误导）。
           只显示真实信息：详情回填的总数 → 人气播放量；都没有就不显示标签 */
        if (b.total > 0) return `${b.total} 首`;
        if (b.playTimes > 0) return `${fmtBig(b.playTimes)} 播放`;
        return '';
    };
    /* ★ 不再渲染 __cardsCarouselBarHTML()（那个宫格/横向轮播切换按钮）：
       它是**歌单列表**的功能，榜单列表（各榜封面宫格）不需要，用户已明确要求移除。
       但仍调用 __bindCardsCarouselBar 以**沿用用户已保存的布局偏好**
       （无按钮时它只做 apply，不再显示切换入口）。 */
    listEl.classList.remove('pl-detail-enhanced');
    listEl.classList.add('pl-uni-aura-host');
    const srcLabel = ({ qq: 'QQ', kugou: '酷狗', netease: '网易' })[rankState.src] || '';
    listEl.innerHTML = `<div class="pl-uni-aura" aria-hidden="true"></div><div class="rank-board-grid is-sleeve-grid">${rankState.boards.map((b, i) => {
        const auraRgb = rgbTupleToCssVar(pickDeterministicRgb(b.name || String(i)));
        return `
        <article class="rank-board-card pl-sleeve-card" data-i="${i}" title="${esc(b.name)}" tabindex="0" style="--card-aura-rgb:${auraRgb};">
            <div class="pl-sleeve-inner">
                <div class="pl-sleeve-stage">
                    <div class="pl-sleeve-art">
                        ${b.cover
                            ? `<div class="pl-art-fallback" style="background:linear-gradient(150deg,${pal[b.hue % pal.length]},${pal[(b.hue + 4) % pal.length]});"></div><img class="pl-art-img is-overlay" src="${esc(b.cover)}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'">`
                            : `<div class="pl-art-fallback" style="background:linear-gradient(150deg,${pal[b.hue % pal.length]},${pal[(b.hue + 4) % pal.length]});"></div>`}
                        <div class="pl-sleeve-glint" aria-hidden="true"></div>
                        ${srcLabel ? `<span class="pl-sleeve-badge">${esc(srcLabel)}</span>` : ''}
                    </div>
                </div>
                <div class="pl-sleeve-body rank-board-meta">
                    <div class="pl-sleeve-head">
                        <div class="rank-board-name pl-sleeve-title">${esc(b.name)}</div>
                        <div class="rank-board-count pl-sleeve-meta">${boardMeta(b)}</div>
                    </div>
                </div>
            </div>
        </article>`;
    }).join('')}</div>`;
    lastRankRenderSig = boardSig;
    const rankGrid = listEl.querySelector('.rank-board-grid');
    if (rankGrid) {
        bindUniversalSleeveEffects(rankGrid, { cardSelector: '.rank-board-card', coverSelector: '.pl-art-img', auraHost: listEl });
        mountUniversalGalleryControls(listEl, rankGrid, {
            items: rankState.boards.map((b) => ({
                title: b.name || '',
                subtitle: boardMeta(b),
                badge: srcLabel || RANK_SRC_LABEL[rankState.src] || '排行榜',
                cover: b.cover || '',
            })),
            openLabel: '查看榜单',
            onOpen: (i) => openBoard(i),
        });
    }
    Aria.__bindCardsCarouselBar(listEl);
    listEl.querySelectorAll('.rank-board-card').forEach(card => {
        card.onclick = () => {
            const idx = Number(card.dataset.i);
            Aria.sharedTransition?.capture('pl-hero', card.querySelector('.pl-sleeve-art') || card);
            openBoard(idx);
        };
    });
    if (preserveScroll && savedTop > 0) listEl.scrollTop = savedTop;
}

let _boardOpenSeq = 0;
/** 暂存当前音源的榜单宫格实时 DOM，返回时 0ms 原位挂载、零重解码白闪 */
let _cachedBoardsView = null;

function clearCachedBoardsView() {
    _cachedBoardsView = null;
}

/* ② 点击榜 → 榜内歌单列表 */
async function openBoard(idx, opts = {}) {
    const b = rankState.boards[idx];
    if (!b) return;
    if (!opts.fromHistory) {
        Aria.workspaceHub?.pushDetail?.('rankings', {
            detailKey: `board:${rankState.src}:${b.key ?? idx}`,
            detailData: { src: rankState.src, idx, boardKey: b.key },
            subTitle: b.name || '',
        });
    }
    const reqSeq = ++_boardOpenSeq;
    const listEl = $('rankList');
    const prevScroll = listEl ? (listEl.scrollTop || 0) : 0;
    const needFetch = (rankState.src === 'qq' && !b._full)
        || (rankState.src === 'kugou' && !b._full)
        || (rankState.src === 'netease');
    /* 暂存活体榜单宫格节点（含 21 张已解码封面），返回时秒回零闪烁 */
    if (listEl && rankState.view === 'boards' && listEl.querySelector('.rank-board-grid')) {
        rankScrollBySrc.set(rankState.src, prevScroll);
        const nodes = Array.from(listEl.childNodes);
        _cachedBoardsView = {
            src: rankState.src,
            sig: lastRankRenderSig,
            scrollTop: prevScroll,
            nodes,
        };
    }
    rankState.boardIdx = idx;
    $('rankChips').hidden = true;
    /* ★ 有预览歌曲时不要在 await 前提前显示 #rankNav，避免把 21 格宫格硬生生顶下去 58px 再切换 */
    if (!Array.isArray(b.songs) || !b.songs.length) {
        rankState.view = 'songs';
        resetRankScroll();
        setRankNav(true, b.name, 0);
        songSkeletonFor(listEl, 9);
    }
    if (needFetch) {
        if (rankState.src === 'qq' && !b._full) {
            const j = await fetchJson(`/api/rank/qq?id=${encodeURIComponent(b.key)}`, 25000);
            const data = (j && j.code === 0 && Array.isArray(j.data)) ? j.data : null;
            b.songs = (data && data.length) ? data : b.songs;
            b._full = true;
        } else if (rankState.src === 'kugou' && !b._full) {
            /* ★ 酷狗 mobilecdnbj 冷启动/限流时首请求可能返回空：同一次点击内自动重试 1 次 */
            let data = null, total = null;
            for (let kt = 0; kt < 2 && !data; kt++) {
                if (kt > 0) await new Promise(r => setTimeout(r, 450));
                const j = await fetchJson(`/api/rank/kugou?id=${encodeURIComponent(b.key)}`, 45000);
                data = (j && j.code === 0 && Array.isArray(j.data) && j.data.length) ? j.data : null;
                if (!data && j && !Array.isArray(j.data)) data = null;
                total = (j && j.total) ? Number(j.total) : null;
            }
            if (data) {
                b.songs = data.map(s => normalizeRankSong(s, 'kugou'));
                if (total > 0) b.total = total;
            }
            b._full = !!data;
        } else if (rankState.src === 'netease') {
            const j = await fetchJson(`/api/rank/ncm?id=${encodeURIComponent(b.key)}`, 25000);
            const data = (j && j.code === 0 && Array.isArray(j.data)) ? j.data : null;
            if (data && data.length) {
                b.songs = data.map(t => ({
                    song: t.name || '', singer: (Array.isArray(t.ar) ? t.ar.map(a => a.name).join(' / ') : (t.artistName || '')),
                    cover: (t.al && (t.al.picUrl || t.al.url)) || b.meta.cover || '', id: t.id, source: 'netease'
                }));
            }
        }
    }
    if (reqSeq !== _boardOpenSeq) return;
    rankState.view = 'songs';
    resetRankScroll();
    setRankNav(true, b.name, (b.songs && b.songs.length) || 0);
    if (b.songs && b.songs.length) {
        renderSongs(b.songs);
    } else {
        Aria.__clearSongView?.(listEl, false);
        listEl.innerHTML = `<div class="rank-error">该榜歌曲暂不可用<br><span style="font-size:11px;opacity:.7">可切换其它榜单，或用搜索播放同名歌曲</span></div>`;
    }
}

/* 统一单曲行事件委托（零 300 闭包重建，兼容原地切源卡片池） */
function ensureRankListDelegation(listEl) {
    if (!listEl || listEl.dataset.rankDelegated === '1') return;
    listEl.dataset.rankDelegated = '1';
    listEl.addEventListener('click', (e) => {
        const target = /** @type {HTMLElement | null} */ (e.target instanceof Element ? e.target : null);
        if (!target) return;
        const songs = listEl._rankSongs;
        if (!Array.isArray(songs) || !songs.length) return;
        if (target.closest('.rank-playall')) {
            playAllRankSongs(songs);
            return;
        }
        if (target.closest('#rankPlayAllDl')) {
            e.stopPropagation();
            batchDownloadSongs(songs, '榜单');
            return;
        }
        const actBtn = /** @type {HTMLElement | null} */ (target.closest('.result-action-btn[data-action]'));
        if (actBtn) {
            e.stopPropagation();
            const song = songs[Number(actBtn.dataset.i)];
            if (!song) return;
            const act = actBtn.dataset.action;
            if (act === 'playnext-rank') playNextRankSong(song);
            else if (act === 'addnow-rank') addNowRankSong(song);
            else if (act === 'addpl-rank') addRankSongToPlaylist(song);
            else if (act === 'fav-rank') toggleRankFav(song, actBtn);
            return;
        }
        const row = /** @type {HTMLElement | null} */ (target.closest('.result-item[data-i]'));
        if (row) {
            const song = songs[Number(row.dataset.i)];
            if (song) playRankSong(song);
        }
    });
}

function buildRankRowsHtml(songs, favKeys) {
    const { viewStyle, density } = loadSongViewPrefs();
    return songs.map((s, i) => {
        const name = s.song || s.name || s.title || '';
        const singer = s.singer || s.author || '';
        const original = s.cover || '';
        const cover = viewStyle === 'lattice' ? rankGridCover(original, density, window.devicePixelRatio)
            : galleryThumbnail(original, 68, window.devicePixelRatio);
        const srcBadge = esc(sourceBadgeText(s.source || rankState.src));
        const durText = esc(formatTrackTimeSec(s.interval || s.duration));
        const np = (window.currentSongData && window.currentSongData.id === String(s.id)) ? ' now-playing-active' : '';
        const isFav = favKeys.has(makeSongKey(s));
        const coverHtml = cover
            ? `<img class="result-cover" src="${esc(cover)}" alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">`
            : `<div class="result-cover" style="display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,0.1);"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="rgba(255,255,255,0.4)" stroke-width="2"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg></div>`;
        return `<div class="result-item${np}" data-i="${i}">
            <span class="rank-sno">${i + 1}</span>
            ${coverHtml}
            <div class="result-info">
                <div class="result-title">${esc(name)}</div>
                <div class="result-artist">${esc(singer)}</div>
            </div>
            <div class="result-meta-col"><span class="result-meta-badge">${srcBadge}</span>${durText ? `<span>${durText}</span>` : ''}</div>
            <div class="result-actions">
                <button class="result-action-btn" data-action="playnext-rank" data-i="${i}" title="下一首播放">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4l8 5-8 5V4z"></path><line x1="15" y1="6" x2="21" y2="6"></line><line x1="15" y1="12" x2="21" y2="12"></line><line x1="5" y1="18" x2="21" y2="18"></line></svg>
                </button>
                <button class="result-action-btn" data-action="addnow-rank" data-i="${i}" title="加入当前播放">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5v14l11-7z"></path></svg>
                </button>
                <button class="result-action-btn" data-action="addpl-rank" data-i="${i}" title="添加到歌单">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                </button>
                <button class="result-action-btn ${isFav ? 'active-fav' : ''}" data-action="fav-rank" data-i="${i}" title="${isFav ? '取消收藏' : '收藏'}">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"></path></svg>
                </button>
            </div>
        </div>`;
    }).join('');
}

/* ③ 普通歌单样式的歌曲列表（result-item 行式，从上到下） */
function renderSongs(songs, opts = {}) {
    const listEl = $('rankList');
    lastRankRenderSig = '';
    lastDailyRenderSig = '';
    if (!opts.skipScrollReset) resetRankScroll();
    if (!Array.isArray(songs) || !songs.length) {
        listEl._rankSongs = [];
        listEl.classList.remove('pl-detail-enhanced', 'pl-uni-aura-host');
        Aria.__clearSongView?.(listEl, false);
        listEl.innerHTML = '<div class="rank-empty">该榜单暂无歌曲</div>';
        return;
    }
    ensureRankListDelegation(listEl);
    listEl._rankSongs = songs;
    const favKeys = getFavoriteKeySet();
    const isDaily = rankState.view === 'daily';
    const curBoard = isDaily ? {} : (rankState.boards[rankState.boardIdx] || {});
    const detailOpts = {
        title: isDaily ? '每日推荐' : (curBoard.name || '榜单详情'),
        badge: isDaily ? (DAILY_SRC_LABEL[dailyState.src] || '今日精选') : (RANK_SRC_LABEL[rankState.src] || '排行榜'),
        songs,
        cover: isDaily ? ((songs.find(s => s && s.cover) || {}).cover || '') : (curBoard.cover || (songs[0] && songs[0].cover) || ''),
        preferSingleCover: !isDaily && Boolean(curBoard.cover),
        favKeys,
        favoriteKey: makeSongKey,
        formatMeta: (s) => {
            const b = sourceBadgeText(s?.source || rankState.src);
            const d = formatTrackTimeSec(s?.interval || s?.duration);
            return d ? `${b} · ${d}` : b;
        },
        onPlay: (idx) => {
            const song = listEl._rankSongs?.[idx];
            if (song) playRankSong(song);
        },
        onSubAction: (idx, kind) => {
            const song = listEl._rankSongs?.[idx];
            if (!song) return;
            if (kind === 'next') playNextRankSong(song);
            else if (kind === 'fav') toggleRankFav(song, null);
        },
        buildRowsHtml: (nextSongs) => buildRankRowsHtml(nextSongs, getFavoriteKeySet()),
        ...(opts.sourceSwitch ? { animate: false, animateHero: false, cardUpdates: opts.cardUpdates } : {}),
    };

    if (isDaily) {
        const covers = collectItemCovers(detailOpts.cover, songs);
        const prefs = loadSongViewPrefs();
        if (covers.length === 4 && (prefs.viewStyle === 'lattice' || prefs.viewStyle === 'list')) {
            detailOpts.covers = covers.map(url => prefs.viewStyle === 'list'
                ? galleryThumbnail(url, 68, window.devicePixelRatio)
                : rankGridCover(url, prefs.density, window.devicePixelRatio));
            detailOpts.cover = detailOpts.covers[0];
        }
    }
    /* ★ 切源快路径：原地复用 Hero / 分段器 / 卡片池，零整页 innerHTML 重建与 scrollTop 归零 */
    if (opts.sourceSwitch && patchDetailContainerSongs(listEl, detailOpts)) {
        return;
    }

    listEl.innerHTML = `
        <div class="rank-list-head">
            <div class="rank-playall">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"></path></svg>播放全部
            </div>
            <span class="rank-head-meta">${songs.length} 首歌曲</span>
            <button class="setting-btn icon-btn" id="rankPlayAllDl" style="width:34px;height:34px;padding:0;display:inline-flex;align-items:center;justify-content:center;" title="批量下载整单歌曲" aria-label="批量下载">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
            </button>
        </div>
        ${buildRankRowsHtml(songs, favKeys)}`;
    /* ★ 榜内歌单恢复 行式⇄宫格 切换（用户要求；与歌单/收藏列表同一套 B1 规范）。
       按钮必须在 innerHTML 注入之后挂载，否则 .rank-list-head 取到旧节点。 */
    Aria.__mountSongView(listEl);
    listEl.classList.remove('pl-uni-aura-host');
    enhanceDetailContainer(listEl, detailOpts);
}

/* 播放全部：整单设为播放队列并播第一首
   ★ skipPlaylistUpdate=true：loadOnlineSong 内部默认会把队列覆盖成单曲
   （playlist=[{...}]），不传 true 会清掉刚 push 的全部歌曲 → 只播第一首 */
function playAllRankSongs(songs) {
    if (!Array.isArray(songs) || !songs.length) return;
    const fallbackSrc = (rankState && rankState.src) || '';
    const q = buildCollectionQueue(songs, 0, fallbackSrc);
    if (!q.playlist.length) return;
    try {
        if (typeof globalThis.playlist !== 'undefined' && Array.isArray(globalThis.playlist)) {
            globalThis.playlist = q.playlist;
            globalThis.currentTrackIndex = q.currentTrackIndex;
        }
    } catch (e) { logCatch('rankings', e); }
    loadOnlineSong(q.playlist[0], true).catch(e => logWarn('rankings', '[Rank] 播放全部失败:', e));
    if (typeof window.recordRecentPlay === 'function') window.recordRecentPlay(q.playlist[0]);
    if (typeof setHint === 'function') setHint(`播放全部：${q.playlist.length} 首已加入播放队列`);
}
/* 下一首播放（插播到当前曲之后） */
function playNextRankSong(song, explicitFallbackSrc) {
    if (!song) return;
    const fallbackSrc = explicitFallbackSrc || (rankState && rankState.src) || '';
    if (typeof globalThis.Aria !== 'undefined' && typeof globalThis.Aria.enqueuePlayNextTrack === 'function') {
        const res = globalThis.Aria.enqueuePlayNextTrack(song, fallbackSrc);
        if (typeof setHint === 'function' && res && res.message) setHint(res.message);
        return;
    }
    addNowRankSong(song);
}
/* 加入当前播放 */
function addNowRankSong(song) {
    if (!song) return;
    const fallbackSrc = (rankState && rankState.src) || '';
    let res = { added: false, duplicate: false };
    try {
        if (typeof globalThis.playlist !== 'undefined' && Array.isArray(globalThis.playlist)) {
            res = enqueueTrack(globalThis.playlist, song, fallbackSrc);
        }
    } catch (e) { logCatch('rankings', e); }
    if (typeof setHint === 'function') {
        if (res.added) setHint('已加入当前播放队列');
        else if (res.duplicate) setHint('已在当前播放队列中');
    }
}
/* 添加到指定歌单：显式传入目标歌曲给 openAddToPlaylist，避免污染当前播放中的 globalThis.currentSongData */
function addRankSongToPlaylist(song) {
    if (!song) return;
    if (typeof openAddToPlaylist === 'function') {
        openAddToPlaylist({
            title: song.song || song.name || '', artist: song.singer || '', cover: song.cover || '',
            source: song.source || '', id: String(song.id != null ? song.id : '')
        }, makeSongKey(song));
    } else if (typeof setHint === 'function') {
        setHint('请点击右上角「＋」将当前歌曲加入歌单');
    }
}
/* 收藏 / 取消收藏 */
function toggleRankFav(song, btn) {
    if (!song) return;
    try {
        const { faved } = toggleFavCore(song);
        if (btn) btn.classList.toggle('active-fav', faved);
        if (typeof setHint === 'function') setHint(faved ? '已加入收藏' : '已取消收藏');
    } catch (e) { logWarn('rankings', '[Rank] 收藏失败:', e); }
}

/* ★ 自建/日推条目 → 播放条目：三处映射（榜单日推页、歌单日推大列表、日推 tab）
   原先各写一份 `{song,name→song, id, source}`，把 mid / hash 全丢了。
   QQ 的原生主键是 mid、酷狗是 hash，丢了以后 loadOnlineSong 只能拿 id 去反查元数据
   （多一次网络往返 = 「加载慢」），酷狗条目更是直接缺标识（= 「点了没反应」）。
   收敛成一个函数，别再让第四份漏字段的映射长出来。 */
function toPlayItem(s) {
    const out = {
        song: s.name || s.song || s.title || '',
        singer: s.singer || s.artist || '',
        cover: s.cover || '',
        id: s.id != null ? String(s.id) : '',
        source: s.source || '',
    };
    if (s.mid) out.mid = String(s.mid);
    if (s.hash) out.hash = String(s.hash);
    if (s.interval != null) out.interval = s.interval;
    return out;
}

function normalizeRankSong(s, src) {
    const tp = s.trans_param || s.trans_obj || {};
    const name = s.name || s.title || s.songname || '';
    const singer = s.singer || s.author || s.singername
        || (Array.isArray(s.authors) ? s.authors.map(a => a.author_name || a.name).join(' / ') : '')
        || (Array.isArray(s.ar) ? s.ar.map(a => a.name).join(' / ') : '');
    /* ★ album_sizable_cover/union_cover 含 {size} 占位符，必须替换为具体尺寸，
       否则 img src 带 {size} 加载失败 → 榜单歌曲全没封面 → 播放也不切封面 */
    const _cov = (u) => (u ? String(u).replace('{size}', '500') : '');
    const cover = _cov(s.cover) || _cov(s.album_sizable_cover) || _cov(tp.union_cover)
        || (s.al && (s.al.picUrl || s.al.url));
    let out = { song: name, singer, cover, id: String(s.id != null ? s.id : s.songId), source: src };
    if (src === 'kugou') {
        out.hash = s.hash || tp.hash_multitrack || tp.ogg_320_hash || s['320hash'] || '';
        out.id = out.hash || String(s.album_audio_id || s.id || '');
        /* 酷狗榜单/接口常给 "歌手 - 歌名" 形 filename，同步剥离前缀与补齐歌手 */
        const cleanKg = cleanKugouSongMeta({
            song: name,
            oriSongName: s.ori_audio_name || s.OriSongName || '',
            suffix: s.suffix || s.Suffix || '',
            fileName: s.filename || s.FileName || '',
            singer: out.singer,
        });
        if (cleanKg.song) out.song = cleanKg.song;
        if (!out.singer && cleanKg.singer) out.singer = cleanKg.singer;
    }
    if (src === 'netease') out.id = String(s.id);
    if (src === 'qq') out.id = String(s.songId || s.id);
    /* QQ 的 mid / mediaMid / 酷狗的 hash 必须一路带到 loadOnlineSong，否则只能拿 id 反查元数据 */
    if (s.mid) out.mid = String(s.mid);
    if (s.mediaMid || s.strMediaMid) out.mediaMid = String(s.mediaMid || s.strMediaMid);
    if (s.hash) out.hash = String(s.hash);
    if (s.interval != null) out.interval = s.interval;
    return out;
}

function playRankSong(s) {
    /* 直接收歌曲对象：原先传下标再回查 rankState.boards[boardIdx]，而日推视图从不设
       boardIdx（初值 -1，只有 openBoard 会赋值）→ 取到 undefined 就静默 return，
       点卡片"没反应"；若之前开过榜，boardIdx 是残留值，还会播成另一首歌。
       同一列表里"播放全部"和三个行内按钮本来就用闭包 songs[...]，只有这里是查表。 */
    if (!s) return;
    const src = String(s.source || rankState.src || '');
    if (src === 'kugou' && !s.hash && !s.id) { tip('酷狗该曲缺少播放标识'); return; }
    loadOnlineSong(s).catch(e => logWarn('rankings', '[Rank] 播放失败:', e));
    if (typeof recordRecentPlay === 'function') recordRecentPlay(s);
}

/* 返回：每日推荐视图 → 关闭弹窗；榜单内 → 回榜单宫格 */
function backToBoards(opts = {}) {
    if (!opts.fromHistory && !rankState.daily && Aria.workspaceHub?.popDetail?.('rankings')) return;
    ++_boardOpenSeq;
    if (rankState.daily) {
        rankState.daily = false;
        closeRankings();
        return;
    }
    const listEl = $('rankList');
    const prevIdx = rankState.boardIdx;
    const heroArt = listEl?.querySelector('.pl-detail-hero-art');
    if (heroArt) Aria.sharedTransition?.capture('pl-hero-back', heroArt);
    rankState.view = 'boards';
    $('rankChips').hidden = true;
    setRankNav(false);
    /* 优先原位挂载活体榜单宫格 DOM（21 张已解码封面零闪烁、0ms 重建） */
    if (listEl && _cachedBoardsView && _cachedBoardsView.src === rankState.src && _cachedBoardsView.nodes.length) {
        const snap = _cachedBoardsView;
        _cachedBoardsView = null;
        Aria.__clearSongView?.(listEl, false);
        listEl.classList.remove('pl-detail-enhanced');
        listEl.classList.add('pl-uni-aura-host');
        listEl.replaceChildren(...snap.nodes);
        lastRankRenderSig = snap.sig;
        cancelRankResetRaf();
        listEl.scrollTop = snap.scrollTop || 0;
        const retCard = listEl.querySelector(`.rank-board-card[data-i="${prevIdx}"] .pl-sleeve-art`);
        if (retCard instanceof HTMLElement) Aria.sharedTransition?.play('pl-hero-back', retCard);
        return;
    }
    renderBoards();
}

/* ============================================================
 * 三、最近播放历史（子歌单样式，最近 → 久远，localStorage）
 * ============================================================ */
const RECENT_KEY = 'aria_recent_history';
/* 历史上限：原先 60 条，两周就满了、老歌直接查不到。
   一条记录约 200B，1000 条 ≈ 200KB，仍在 localStorage 预算内。 */
const RECENT_MAX = 1000;

/* 同一首歌在不同调用点带的 id 口径不一样（QQ 有 id 也有 mid、酷狗把 hash 塞进 mid），
   只按 `source:(id||mid||hash)` 建键会让一次加载产生两个键 → 历史里出现两遍。
   这里按「该源的原生主键」归一，另外再叠一条标题+歌手指纹做兜底。 */
function historyIdentity(songInfo) {
    const src = platformKeyOf(songInfo.source);
    const id = songInfo.id != null ? String(songInfo.id) : '';
    const mid = songInfo.mid != null ? String(songInfo.mid) : '';
    const hash = songInfo.hash != null ? String(songInfo.hash) : '';
    const nativeId = src === 'tencent' ? (mid || id) : src === 'kugou' ? (hash || id) : (id || mid || hash);
    const title = titleOf(songInfo).toLowerCase();
    const artist = artistOf(songInfo).toLowerCase();
    return {
        key: nativeId ? `${src}:${nativeId}` : '',
        sig: title ? `${title}|${artist}` : '',
    };
}

function getRecentHistory() {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { return []; }
}
function saveRecentHistory(list) {
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX))); } catch (e) { logCatch('rankings', e); }
}
if (typeof window !== 'undefined') {
    /* 130-playlists 历史播放子页的单条删除/清空复用 */
    window.saveRecentHistory = saveRecentHistory;
    window.getRecentHistory = getRecentHistory;
}

function recordRecentPlay(songInfo) {
    if (!songInfo || !(songInfo.id || songInfo.mid || songInfo.hash)) return;
    const { key, sig } = historyIdentity(songInfo);
    if (!key && !sig) return;
    const item = {
        key: key || sig,
        sig,
        title: titleOf(songInfo) || '未知歌曲',
        artist: artistOf(songInfo) || '未知歌手',
        cover: songInfo.cover || '',
        source: platformKeyOf(songInfo.source) || songInfo.source || '',
        id: songInfo.id || songInfo.mid || songInfo.hash || '',
        mid: songInfo.mid || '',
        hash: songInfo.hash || '',
        at: Date.now()
    };
    /* 键或标题指纹任一命中即视为同一首歌；旧条目缺 sig 时按 key 兜底比较 */
    let list = getRecentHistory().filter(it => {
        if (it.key === item.key) return false;
        if (item.sig && it.sig && it.sig === item.sig) return false;
        return true;
    });
    list.unshift(item);
    saveRecentHistory(list);
    renderRecentWidget();
}
window.recordRecentPlay = recordRecentPlay;

function renderRecentWidget() {
    const recent = getRecentHistory();
    const el = $('recentEntryMeta');
    if (el) el.textContent = recent.length ? `${recent.length} 首 · 点击查看` : '暂无播放记录';
}

let lastRecentRenderSig = '';

function openRecent() {
    const ov = $('recentOverlay');
    if (!ov) return;
    ov.classList.add('visible');
    const list = getRecentHistory();
    const listEl = $('recentList');
    if (!listEl) return;
    const head = list[0] || {};
    const recentSig = list.length
        ? `list|${list.length}|${head.at || 0}|${head.id || head.mid || head.hash || head.title || ''}|${Aria.__songView || ''}`
        : 'empty';
    if (lastRecentRenderSig === recentSig && listEl.children.length > 0) {
        return;
    }
    lastRecentRenderSig = recentSig;
    if (!list.length) {
        listEl.classList.remove('pl-detail-enhanced', 'pl-uni-aura-host');
        Aria.__clearSongView?.(listEl, false);
        listEl.innerHTML = `
            <div class="aria-empty-state">
                <div class="aria-empty-ico"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"></circle><polyline points="12 7 12 12 15 14"></polyline></svg></div>
                <div class="aria-empty-title">还没有播放过歌曲</div>
                <div class="aria-empty-sub">听过的旋律会自动沉淀在这里，方便随时回味</div>
                <div class="aria-empty-actions">
                    <button type="button" class="aria-empty-btn" data-recent-nav="roaming">开启听歌漫游</button>
                    <button type="button" class="aria-empty-btn is-ghost" data-recent-nav="rankings">逛逛热门榜单</button>
                </div>
            </div>`;
        listEl.querySelectorAll('[data-recent-nav]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const route = btn.getAttribute('data-recent-nav');
                if (route && typeof globalThis.Aria?.workspaceHub?.openRoute === 'function') {
                    globalThis.Aria.workspaceHub.openRoute(route);
                }
            });
        });
        return;
    }
    listEl.innerHTML = `
        <div class="rank-list-head">
            <div class="play-all-btn" id="recentPlayAllBtn">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z"></path></svg>
                <span>播放全部</span>
            </div>
            <span class="rank-head-meta">${list.length} 条播放记录</span>
            <button type="button" class="setting-btn" id="recentClearBtn" style="height:32px;padding:0 12px;border-radius:999px;font-size:12px;">清空记录</button>
        </div>
        ${list.map((it, i) => {
            const srcBadge = esc(sourceBadgeText(it.source));
            const timeStr = it.at ? esc(new Date(it.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })) : '';
            return `
                <div class="result-item" data-i="${i}">
                    ${it.cover ? `<img class="result-cover" src="${esc(it.cover)}" alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">` : `<div class="result-cover" style="display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,0.1);"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="rgba(255,255,255,0.4)" stroke-width="2"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg></div>`}
                    <div class="result-info">
                        <div class="result-title">${esc(it.title)}</div>
                        <div class="result-artist">${esc(it.artist)}</div>
                    </div>
                    <div class="result-meta-col"><span class="result-meta-badge">${srcBadge}</span>${timeStr ? `<span>${timeStr}</span>` : ''}</div>
                    <div class="result-actions">
                        <button class="result-action-btn" data-action="playnext-recent" data-i="${i}" title="下一首播放">
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4l8 5-8 5V4z"></path><line x1="15" y1="6" x2="21" y2="6"></line><line x1="15" y1="12" x2="21" y2="12"></line><line x1="5" y1="18" x2="21" y2="18"></line></svg>
                        </button>
                        <button class="result-action-btn" data-action="addnow-recent" data-i="${i}" title="加入当前播放">
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5v14l11-7z"></path></svg>
                        </button>
                        <button class="rank-del" data-i="${i}" title="移出" aria-label="移出"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg></button>
                    </div>
                </div>`;
        }).join('')}`;
    Aria.__mountSongView(listEl);
    listEl.classList.remove('pl-uni-aura-host');
    enhanceDetailContainer(listEl, {
        title: '最近播放',
        badge: '历史记录',
        songs: list,
        cover: (list.find(it => it && it.cover) || {}).cover || '',
    });
    const playAllBtn = $('recentPlayAllBtn');
    if (playAllBtn) {
        playAllBtn.onclick = () => {
            const playable = list
                .map(it => toPlayItem({ source: it.source, id: it.id, mid: it.mid, hash: it.hash, song: it.title, singer: it.artist, cover: it.cover }))
                .filter(s => s.id || s.mid || s.hash);
            if (playable.length) playAllRankSongs(playable);
        };
    }
    const clearBtn = $('recentClearBtn');
    if (clearBtn) {
        clearBtn.onclick = () => {
            saveRecentHistory([]);
            openRecent();
            renderRecentWidget();
        };
    }
    listEl.querySelectorAll('.result-item').forEach(el => {
        el.onclick = (e) => {
            if (e.target.closest('.rank-del') || e.target.closest('.result-action-btn')) return;
            const it = list[Number(el.dataset.i)];
            if (!it) return;
            const info = { source: it.source, id: it.id, mid: it.mid, hash: it.hash, song: it.title, singer: it.artist, cover: it.cover, url: it.url, key: it.key };
            if (info.source === 'local' && info.url) {
                const curList = typeof globalThis.playlist !== 'undefined' && Array.isArray(globalThis.playlist) ? globalThis.playlist : [];
                const curIdx = typeof globalThis.currentTrackIndex === 'number' ? globalThis.currentTrackIndex : 0;
                const q = insertNextAndPlay(curList, info, 'local', curIdx);
                if (q.index >= 0 && typeof globalThis.playlist !== 'undefined') {
                    globalThis.playlist = q.playlist;
                    globalThis.currentTrackIndex = q.currentTrackIndex;
                    loadPlaylistTrack(q.currentTrackIndex).catch(err => logWarn('rankings', '[Recent] 本地播放失败:', err));
                    recordRecentPlay(q.track);
                }
                return;
            }
            if (info.source && (info.id || info.mid || info.hash)) {
                loadOnlineSong(info).catch(err => logWarn('rankings', '[Recent] 播放失败:', err));
                recordRecentPlay(info);
            }
        };
    });
    listEl.querySelectorAll('.result-action-btn[data-action="playnext-recent"]').forEach(btn => {
        btn.onclick = (e) => {
            e.stopPropagation();
            const it = list[Number(btn.dataset.i)];
            if (!it) return;
            playNextRankSong({ source: it.source, id: it.id, mid: it.mid, hash: it.hash, song: it.title, singer: it.artist, cover: it.cover, url: it.url, key: it.key }, it.source || '');
        };
    });
    listEl.querySelectorAll('.result-action-btn[data-action="addnow-recent"]').forEach(btn => {
        btn.onclick = (e) => {
            e.stopPropagation();
            const it = list[Number(btn.dataset.i)];
            if (!it) return;
            addNowRankSong({ source: it.source, id: it.id, mid: it.mid, hash: it.hash, song: it.title, singer: it.artist, cover: it.cover, url: it.url, key: it.key });
        };
    });
    listEl.querySelectorAll('.rank-del').forEach(btn => {
        btn.onclick = (e) => {
            e.stopPropagation();
            const l2 = getRecentHistory();
            l2.splice(Number(btn.dataset.i), 1);
            saveRecentHistory(l2);
            openRecent();
            renderRecentWidget();
        };
    });
    /* 清空历史已在工具条 #recentClearBtn 直接提供 */
}
function closeRecent() { $('recentOverlay')?.classList.remove('visible'); }

registerRoutePrewarmer('recent', async (opts) => {
    await preloadImages(collectCoverUrls(getRecentHistory(), 24), { limit: 24, priority: Boolean(opts && opts.priority) });
});

registerRoutePrewarmer('daily', async (opts) => {
    const priority = Boolean(opts && opts.priority);
    const enabledSrcs = dailySrcOrder.filter((s) => {
        try { return !!(typeof selfhostEnabled === 'function' && selfhostEnabled(s)); } catch { return false; }
    });
    const srcs = enabledSrcs.length ? enabledSrcs : ['netease'];
    const urls = [];
    await Promise.all(srcs.map(async (src) => {
        const cached = dailyState.cache[src];
        const cachedAt = dailyState.cacheAt[src] || 0;
        if (Array.isArray(cached) && cached.length && (Date.now() - cachedAt) < DAILY_CACHE_TTL_MS) {
            urls.push(...collectCoverUrls(cached, 14));
            return;
        }
        try {
            const res = await fetchDailySourceDedup(src);
            if (res && res.ok && Array.isArray(res.list) && res.list.length) {
                urls.push(...collectCoverUrls(res.list, 14));
            }
        } catch (e) { logCatch('rankings', e); }
    }));
    const prefs = loadSongViewPrefs();
    const previews = prefs.viewStyle === 'lattice'
        ? urls.map(url => rankGridCover(url, prefs.density, window.devicePixelRatio))
        : prefs.viewStyle === 'list' ? urls.map(url => galleryThumbnail(url, 68, window.devicePixelRatio)) : urls;
    await preloadImages(previews, { limit: 24, priority });
});

registerRoutePrewarmer('rankings', async (opts) => {
    const priority = Boolean(opts && opts.priority);
    const ordered = orderedRankSources();
    const src = ordered[0] || rankState.src || 'qq';
    const cached = rankBoardCache[src];
    const cachedAt = rankBoardCacheAt[src] || 0;
    if (Array.isArray(cached) && cached.length && (Date.now() - cachedAt < RANK_CACHE_TTL_MS)) {
        await preloadImages(collectCoverUrls(cached, 24), { limit: 24, priority });
        return;
    }
    try {
        await fetchRankBoardsForSource(src, { priority });
    } catch (e) { logCatch('rankings', e); }
});

/* ============================================================
 * 四、播放统计（累计写入交由 core/listenStatsReport；弹窗呈现交由 app/256-listen-stats）
 * ============================================================ */
const _statTracker = createTickTracker();
if (typeof globalThis.Aria !== 'undefined') {
    globalThis.Aria.__resetPlayStatsTick = () => resetTickForTrack(_statTracker);
}
window.recordPlayStats = function (sec) {
    if (!window.currentSongData) return;
    const res = applyPlayTick(loadStoredStats(), _statTracker, sec, window.currentSongData, Date.now());
    if (res.changed) saveStoredStats(res.stats);
};

function openStats() { openListenStatsOverlay(); }
function closeStats() { closeListenStatsOverlay(); }

/* ============================================================
 * 五、EQ 分享码（复制 / 导入走毛玻璃弹窗）
 * ============================================================ */
function b64EncodeUnicode(str) { return btoa(unescape(encodeURIComponent(str))); }
function b64DecodeUnicode(str) { return decodeURIComponent(escape(atob(str))); }
function tip(msg) {
    try { if (typeof setHint === 'function') { setHint(msg); return; } } catch (e) { logCatch('rankings', e); }
    try { if (window.setHint) window.setHint(msg); } catch (e) { logCatch('rankings', e); }
}
window.copyEqShareCode = function () {
    if (typeof eqGains === 'undefined' || typeof eqActivePreset === 'undefined') { tip('均衡器暂不可用'); return; }
    const payload = JSON.stringify({ v: 1, g: eqGains, p: eqActivePreset || '自定义' });
    const code = 'AriaEQ1.' + b64EncodeUnicode(payload);
    try {
        navigator.clipboard.writeText(code).then(() => tip('EQ 分享码已复制'), () => tip('复制失败，手动拷贝: ' + code));
    } catch { tip('复制失败'); }
};
window.importEqShareCode = function () {
    /* ★ 自行设计的毛玻璃输入弹窗（替代浏览器原生 prompt） */
    window.showGlassPrompt({
        title: '导入 EQ 分享码',
        placeholder: 'AriaEQ1.xxx',
        value: '',
        onSubmit(value) {
            if (!value) return;
            try {
                const base = value.trim().replace(/^AriaEQ1\./, '');
                const obj = JSON.parse(b64DecodeUnicode(base));
                if (obj && Array.isArray(obj.g) && obj.g.length === 10) {
                    if (typeof applyEqGains === 'function') applyEqGains(obj.g.map(Number));
                    if (typeof buildEqBands === 'function') buildEqBands();
                    if (typeof buildEqPresets === 'function') buildEqPresets();
                    tip('EQ 预设已导入');
                } else {
                    tip('分享码无效');
                }
            } catch { tip('分享码解析失败'); }
        }
    });
};

/* ============================================================
 * 六、歌单批量下载 / 合并
 * ============================================================ */
function triggerSingleDownload(blob, fileName) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

window.batchDownloadSongs = async function (songs, label) {
    if (!Array.isArray(songs) || !songs.length) return tip((label || '') + '没有可下载的歌曲');
    let ok = 0, fail = 0;
    const files = [];
    let singleBlob = null;
    let singleName = '';
    const useZip = songs.length > 1;
    tip(`开始批量下载 ${songs.length} 首...`);
    for (let i = 0; i < songs.length; i++) {
        const s = songs[i];
        const src = s.source || window.currentSongData?.source || '';
        const id = s.id || s.mid || '';
        const mid = s.mid || '';
        if (!src || !id) { fail++; continue; }
        try {
            const url = await fetchPlayUrlForPreload(String(id), mid, src, s.title || s.song || '', s.duration || s.interval || 0, s.artist || s.singer || '', s.mediaMid || '');
            if (!url) { fail++; continue; }
            let blob = null;
            try {
                const res = await fetch(url);
                if (res.ok) blob = await res.blob();
            } catch (e) { logWarn('rankings', '批量下载预载失败:', e); }
            if (!blob) {
                try {
                    const pr = await fetch(`/proxy?url=${encodeURIComponent(url)}`);
                    if (pr.ok) blob = await pr.blob();
                } catch (e) { logWarn('rankings', '批量下载代理兜底失败:', e); }
            }
            if (blob) {
                const artist = s.artist || s.singer || '';
                const title = s.title || s.song || String(i + 1);
                const fileName = sanitizeZipEntryName(`${artist ? artist + ' - ' : ''}${title}.mp3`);
                if (useZip) {
                    files.push({ name: fileName, data: new Uint8Array(await blob.arrayBuffer()) });
                    if (files.length === 1) {
                        singleBlob = blob;
                        singleName = fileName;
                    }
                    tip(`正在打包 ${i + 1}/${songs.length}...`);
                } else {
                    triggerSingleDownload(blob, fileName);
                }
                ok++;
            } else { fail++; }
        } catch (e) {
            logCatch('rankings', e);
            fail++;
        }
    }
    if (useZip && files.length === 1 && singleBlob) {
        triggerSingleDownload(singleBlob, singleName);
    } else if (useZip && files.length > 1) {
        const cleanLabel = sanitizeZipEntryName(String(label || 'Aria_Playlist').trim() || 'Aria_Playlist').replace(/\.mp3$/i, '');
        const zipBlob = buildZipBlob(files);
        triggerSingleDownload(zipBlob, `${cleanLabel}.zip`);
    }
    tip(useZip && files.length > 1
        ? `已打包下载 ${ok} 首（失败 ${fail} 首）`
        : `批量下载完成：成功 ${ok} 首，失败 ${fail} 首`);
};

window.mergePlaylistInto = function (srcPlId) {
    const pls = getPlaylists();
    const srcPl = pls.find(p => p.id === srcPlId);
    const items = pls.filter(p => p.id !== srcPlId).map(p => ({
        name: p.name,
        meta: `${p.songs.length} 首`
    }));
    window.showGlassPick({
        title: `将「${srcPl ? srcPl.name : '当前歌单'}」合并到...`,
        items,
        onPick(i) {
            const others = getPlaylists().filter(p => p.id !== srcPlId);
            const target = others[i];
            if (!target || !srcPl) return;
            const keys = new Set(target.songs.map(s => s.key || `${s.source}:${s.id || s.mid}`));
            srcPl.songs.forEach(s => {
                const k = s.key || `${s.source}:${s.id || s.mid}`;
                if (!keys.has(k)) { target.songs.push({ ...s }); keys.add(k); }
            });
            savePlaylists(getPlaylists());
            tip(`已合并 ${srcPl.songs.length} 首到「${target.name}」`);
        }
    });
};

/* ================= 事件挂接 ================= */
(function initRankingsUI() {
    if (typeof document === 'undefined') return;
    $('openRankingsBtn')?.addEventListener('click', openRankings);
    $('openDailyBtn')?.addEventListener('click', openDailyRecommend);
    $('rankingsCloseBtn')?.addEventListener('click', closeRankings);
    $('rankingsOverlay')?.addEventListener('click', (e) => { if (e.target === e.currentTarget) closeRankings(); });
    $('rankTabs')?.addEventListener('click', (e) => {
        const btn = e.target.closest('.source-btn');
        /* ★ 仅处理榜单源按钮；残留的 data-daily 按钮（dataset.rsrc 为空）直接忽略，
           避免把 undefined 传入 loadRankSource 导致选中错乱/误落网易云分支 */
        if (btn && btn.dataset.rsrc && btn.dataset.rsrc !== rankState.src) {
            const listEl = $('rankList');
            if (listEl && rankState.view === 'boards') {
                rankScrollBySrc.set(rankState.src, listEl.scrollTop || 0);
                rankPrevCovers = Aria.inkImage?.capturePrevCovers?.(listEl, 120) || [];
            }
            rankPendingSourceFx = true;
            loadRankSource(btn.dataset.rsrc);
        }
    });
    $('rankBackBtn')?.addEventListener('click', () => backToBoards());
    Aria.__rankRetry = () => loadRankSource(rankState.src);
    (Aria.__wsDetailRestorers ||= new Map()).set('rankings', async ({ detailKey, detailData }) => {
        const d = detailData || {};
        rankState.daily = false;
        setRankPageTitle('榜单');
        if (!detailKey) {
            renderRankTabs(rankState.src);
            if (rankState.view === 'songs') backToBoards({ fromHistory: true });
            else if (rankState.view !== 'boards' || !rankState.boards.length) loadRankSource(rankState.src);
            return;
        }
        const targetSrc = d.src || rankState.src;
        renderRankTabs(targetSrc);
        if (rankState.src !== targetSrc || !rankState.boards.length) {
            const cached = rankBoardCache[targetSrc];
            if (Array.isArray(cached) && cached.length) {
                rankState.src = targetSrc;
                rankState.boards = cached;
            } else {
                await loadRankSource(targetSrc);
            }
        }
        let idx = Number.isInteger(d.idx) ? d.idx : -1;
        if (d.boardKey != null && (!rankState.boards[idx] || String(rankState.boards[idx].key) !== String(d.boardKey))) {
            idx = rankState.boards.findIndex(b => String(b.key) === String(d.boardKey));
        }
        if (idx >= 0 && rankState.boards[idx]) {
            await openBoard(idx, { fromHistory: true });
        } else {
            backToBoards({ fromHistory: true });
        }
    });

    $('openStatsBtn')?.addEventListener('click', openStats);
    $('statsCloseBtn')?.addEventListener('click', closeStats);
    $('statsOverlay')?.addEventListener('click', (e) => { if (e.target === e.currentTarget) closeStats(); });

    $('recentCloseBtn')?.addEventListener('click', closeRecent);
    $('recentOverlay')?.addEventListener('click', (e) => { if (e.target === e.currentTarget) closeRecent(); });

    /* EQ 分享码按钮 */
    $('eqShareBtn')?.addEventListener('click', () => window.copyEqShareCode());
    $('eqImportBtn')?.addEventListener('click', () => window.importEqShareCode());

    /* 启动统计 tick（5s 汇总时长）★ 无条件启动：audio 加载完成前先置 null，就绪后自动接管 */
    if (!Aria.__statsTimer) {
        let last = 0;
        Aria.__statsTimer = setInterval(() => {
            try {
                if (typeof audio !== 'undefined' && audio && !audio.paused && window.currentSongData) {
                    const t = audio.currentTime || 0;
                    const dt = t - last;
                    if (dt > 0 && dt < 30) window.recordPlayStats(dt);
                    last = t;
                } else {
                    /* 无可播音频或切歌后 currentTime 重置，基准归零避免误报大段时长 */
                    last = 0;
                    if (typeof audio !== 'undefined' && audio) last = audio.currentTime || 0;
                }
            } catch (e) { logCatch('rankings', e); }
        }, 5000);
    }
})();

Aria.__rankRefresh = () => loadRankSource(rankState.src);

/* 跨分片 API */
window.openRecent = openRecent;
window.closeRecent = closeRecent;
window.getRecentHistory = getRecentHistory;
window.openBoard = openBoard;
window.backToBoards = backToBoards;

export { openRankings, closeRankings, loadRankSource, openRecent, openStats, renderRecentWidget, recordRecentPlay, getRecentHistory, saveRecentHistory };
