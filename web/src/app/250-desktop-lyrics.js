/* ============================================================
 * 250-desktop-lyrics.js — 桌面歌词
 * 主窗口侧：开关按钮状态维护 + 每 120ms 把当前行/进度/逐字词/翻译
 * 写入 localStorage('aria_dtk_state')，desktop_lyrics 窗口经
 * storage 事件即时渲染（同源跨窗口共享存储）。
 * ============================================================ */
import { audio } from './20-lyrics-render.js';
import { saveSettings } from './180-boot-config.js';
import { logCatch } from '../services/log.js';
import { registerSettingsHook } from '../core/settingsRegistry.js';
import { translatePhrase } from '../core/i18n.js';
import { deriveEmotionGradient, diversifyEmotionPalette } from '../utils/colorUtils.js';

(function () {
  /* 动态壁纸镜像窗绝不向桌面歌词写状态或争夺窗口控制权 */
  if (typeof window !== 'undefined' && /[?&]wallpaper=1(?:&|$)/.test(window.location.search || '')) return;
  const btn = document.getElementById('desktopLyricsBtn');
  if (!btn) return;

  /* ★ 远程页面的 window.__TAURI__ 是注入的，可能晚于本模块 eval（与 240-titlebar 同源问题）。
     因此不能在此处一次性捕获 invoke —— 必须在点击/调用时动态解析，
     否则注入一旦晚到，invoke 永久为 null，桌面歌词按钮形同虚设。 */
  function getInvoke() {
    const TA = window.__TAURI__;
    return TA && TA.core && typeof TA.core.invoke === 'function' ? TA.core.invoke.bind(TA.core) : null;
  }

  const LS_STATE = 'aria_dtk_state';
  const LS_ENABLED = 'aria_dtk_enabled';
  const LS_LOCKED = 'aria_dtk_locked';
  const LS_POS = 'aria_dtk_pos';
  const LS_CLOSED = 'aria_dtk_closed';
  /* ★ 应用设置档（与 constants.js 的 SETTINGS_STORAGE_KEY 一致），
     桌面歌词位置随 settings 一并同步到后端 user_config.json */
  const LS_SETTINGS = 'lyrics_player_settings';

  let enabled = localStorage.getItem(LS_ENABLED) === '1';

  function refreshBtn() {
    const locked = localStorage.getItem(LS_LOCKED) === '1' && enabled;
    btn.classList.toggle('active-dl', enabled);
    btn.setAttribute('data-tooltip', locked ? '解锁桌面歌词' : '桌面歌词');
    btn.setAttribute('aria-label', locked ? '解锁桌面歌词' : '桌面歌词');
  }

  /* ★ 从 userconfig(设置档 interface.desktopLyricsPosition) 读取上次位置 */
  function readPosFromSettings() {
    try {
      const raw = localStorage.getItem(LS_SETTINGS);
      if (!raw) return null;
      const s = JSON.parse(raw);
      const pos = s && s.interface ? s.interface.desktopLyricsPosition : null;
      if (Array.isArray(pos) && pos.length === 2 && isFinite(pos[0]) && isFinite(pos[1])) return [pos[0], pos[1]];
      return null;
    } catch (_e) { return null; }
  }

  function readSavedPos() {
    /* ★ 优先读取歌词窗口松手瞬间直写的 LS_POS（最新真实坐标），再回退到 settings 档（user_config.json 跨重装恢复） */
    try {
      const q = JSON.parse(localStorage.getItem(LS_POS) || 'null');
      if (Array.isArray(q) && q.length === 2 && isFinite(q[0]) && isFinite(q[1]) && q[0] > -8000 && q[1] > -8000) return [q[0], q[1]];
    } catch (_e) { logCatch('desktopLyrics', _e); }
    const p = readPosFromSettings();
    if (p && p[0] > -8000 && p[1] > -8000) return p;
    return null;
  }

  /* 位置写入 userconfig 档：歌词窗口拖动后写 aria_dtk_pos，
     本窗口收到 storage 事件后合并进 settings 档再同步后端 */
  function persistPosToSettings(pos) {
    if (!Array.isArray(pos) || pos.length < 2) return;
    try {
      const raw = localStorage.getItem(LS_SETTINGS);
      let s = null;
      try { s = raw ? JSON.parse(raw) : null; } catch (_e) { s = null; }
      if (!s || typeof s !== 'object') s = {};
      if (!s.interface || typeof s.interface !== 'object') s.interface = {};
      s.interface.desktopLyricsPosition = [pos[0], pos[1]];
      localStorage.setItem(LS_SETTINGS, JSON.stringify(s));
      /* 同步进内存 appSettings，避免 saveSettings 整体覆盖时丢位置 */
      if (typeof window !== 'undefined' && window.appSettings) {
        if (!window.appSettings.interface) window.appSettings.interface = {};
        window.appSettings.interface.desktopLyricsPosition = [pos[0], pos[1]];
      }
      /* 防抖同步到本地 user_config.json */
      if (typeof window !== 'undefined' && typeof window.syncConfigToBackend === 'function') {
        clearTimeout(window._dtkPosCfgT);
        window._dtkPosCfgT = setTimeout(function () { window.syncConfigToBackend(); }, 400);
      }
    } catch (_e) { logCatch('desktopLyrics', _e); }
  }

  async function showWin() {
    syncPushTimer();
    const invoke = getInvoke();
    if (!invoke) return false;
    const pos = readSavedPos();
    try {
      await invoke('desktop_lyrics_show', { show: true, x: pos ? pos[0] : null, y: pos ? pos[1] : null });
    } catch (e) {
      logCatch('desktopLyrics', e);
      enabled = false;
      localStorage.setItem(LS_ENABLED, '0');
      refreshBtn();
      syncPushTimer();
      if (typeof globalThis.showToast === 'function') {
        globalThis.showToast(`${translatePhrase('无法打开桌面歌词')}：${String(e?.message || e || translatePhrase('未知错误'))}`);
      }
      return false;
    }
    if (localStorage.getItem(LS_LOCKED) === '1') {
      await invoke('desktop_lyrics_click_through', { enable: true }).catch((e) => logCatch('desktopLyrics', e));
    }
    return true;
  }

  function hideWin() {
    syncPushTimer();
    const invoke = getInvoke();
    if (!invoke) return;
    invoke('desktop_lyrics_show', { show: false, x: null, y: null }).catch((e) => logCatch('desktopLyrics', e));
  }

  btn.addEventListener('click', async () => {
    if (enabled && localStorage.getItem(LS_LOCKED) === '1') {
      /* 已锁定穿透：第一次点击主界面按钮即解锁 */
      localStorage.setItem(LS_LOCKED, '0');
      const invoke = getInvoke();
      if (invoke) await invoke('desktop_lyrics_click_through', { enable: false }).catch((e) => logCatch('desktopLyrics', e));
      refreshBtn();
      return;
    }
    enabled = !enabled;
    localStorage.setItem(LS_ENABLED, enabled ? '1' : '0');
    refreshBtn();
    if (enabled) { showWin(); push(true); } else { hideWin(); }
  });

  /* 歌词窗口里点了 ✕：同步主界面按钮状态 */
  window.addEventListener('storage', (e) => {
    if (e.key === LS_CLOSED && e.newValue) {
      enabled = false;
      localStorage.setItem(LS_ENABLED, '0');
      refreshBtn();
    }
    /* ★ 歌词窗口侧锁定状态变化时同步按钮提示（按钮即解锁入口） */
    if (e.key === LS_LOCKED) {
      refreshBtn();
    }
    /* ★ 歌词窗口拖动/移动后写入 aria_dtk_pos：
       合并进 settings 档(interface.desktopLyricsPosition)并同步后端 user_config.json，
       保证重启后位置不丢 */
    if (e.key === LS_POS && e.newValue) {
      try {
        const pos = JSON.parse(e.newValue);
        if (Array.isArray(pos) && pos.length === 2) persistPosToSettings(pos);
      } catch (_e) { logCatch('desktopLyrics', _e); }
    }
  });

  /* 计算每个词的填充比例数组（逐字逐词高亮） */
  function calcFills(cur, nx, tms) {
    if (!cur || !Array.isArray(cur.words) || cur.words.length === 0) return null;
    const fills = new Array(cur.words.length);
    const curStart = typeof cur.start === 'number' ? cur.start : 0;
    const nxStart = nx && typeof nx.start === 'number' ? nx.start : (curStart + (typeof cur.duration === 'number' ? cur.duration : 5000));
    const lineDur = Math.max(1, nxStart - curStart);
    for (let i = 0; i < cur.words.length; i++) {
      const w = cur.words[i];
      const ws = typeof w.start === 'number' ? w.start : curStart;
      const we = typeof w.end === 'number' ? w.end : (ws + Math.floor(lineDur / cur.words.length));
      const dur = Math.max(1, we - ws);
      const raw = (tms - ws) / dur;
      fills[i] = Math.max(0, Math.min(1, raw));
    }
    return fills;
  }

  /* ★ 性能（2026-11-19）：样式探测 TTL 延长至 5s，并优先读内联 CSS 变量避免强制 style recalc */
  let _styleProbeAt = 0;
  let _styleProbe = null;
  const STYLE_PROBE_TTL = 5000;
  let _dtkBc = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      _dtkBc = new BroadcastChannel('aria_dtk_sync');
      _dtkBc.onmessage = (ev) => {
        if (!ev || typeof ev.data !== 'string' || ev.data.indexOf('__dtkPos') === -1) return;
        try {
          const msg = JSON.parse(ev.data);
          if (msg && Array.isArray(msg.__dtkPos) && msg.__dtkPos.length === 2) {
            persistPosToSettings(msg.__dtkPos);
          }
        } catch (_e) { logCatch('desktopLyrics', _e); }
      };
    }
  } catch (_e) { _dtkBc = null; }
  function buildEmColorMap() {
    const map = {};
    try {
      const ws = (typeof globalThis !== 'undefined' && Array.isArray(globalThis.aiEmotionWords)) ? globalThis.aiEmotionWords : [];
      const max = Math.min(ws.length, 120);
      const list = diversifyEmotionPalette(ws.slice(0, max).filter(w => w && w.word && w.color));
      for (let i = 0; i < list.length; i++) {
        const w = list[i];
        const g = deriveEmotionGradient(w.color, w.color_end || w.colorEnd || null, false, { seed: String(w.word), variant: i % 3 });
        map[String(w.word).trim()] = { c1: g.start, c2: g.end };
      }
    } catch (e) { logCatch('desktopLyrics', e); }
    return map;
  }
  function probeStyles() {
    const now = Date.now();
    if (_styleProbe && now - _styleProbeAt < STYLE_PROBE_TTL) return _styleProbe;
    _styleProbeAt = now;
    const st = _styleProbe || {};
    try {
      const rootEl = typeof document !== 'undefined' ? document.documentElement : null;
      const inlineTheme = rootEl ? rootEl.style.getPropertyValue('--aria-accent').trim() : '';
      const inlineFont = rootEl ? rootEl.style.getPropertyValue('--app-font-family').trim() : '';
      const rootCs = (!inlineTheme || !inlineFont) && rootEl ? getComputedStyle(rootEl) : null;
      st.themeColor = inlineTheme || (rootCs ? rootCs.getPropertyValue('--aria-accent').trim() : '') || '#E8BE6A';
      st.fontFamily = inlineFont || (rootCs ? rootCs.getPropertyValue('--app-font-family').trim() : '') || undefined;
    } catch (_e) { logCatch('desktopLyrics', _e); }
    try {
      let visualMode = false;
      if (typeof document !== 'undefined' && document.querySelector('.player-container')) {
        visualMode = /(?:view-wordcloud|view-pv|view-tunnel|view-dimension|view-letterpress|view-neon|view-prism|view-astrolabe|view-vitrail|view-focalcut|view-sumi|view-automaton|view-hakoniwa|view-voxelium|view-weave|view-echomap|view-mist|view-linebreak|view-shadowplay)/.test(document.querySelector('.player-container').className);
      }
      const el = document.querySelector('.player-container:not(.preview-player) .lrc-original')
              || document.querySelector('.lrc-original');
      st.lyricFontFamily = el ? getComputedStyle(el).fontFamily : undefined;
      const rootFw = document.documentElement ? document.documentElement.style.getPropertyValue('--aria-lyric-font-weight').trim() : '';
      st.lyricFontWeight = rootFw ? Number(rootFw) : undefined;
      if (visualMode) {
        st.lyricFontSize = undefined;
      } else {
        const fs = el ? parseFloat(getComputedStyle(el).fontSize) : 0;
        st.lyricFontSize = (!fs || !isFinite(fs)) ? undefined : `${Math.min(72, Math.max(16, Math.round(fs)))}px`;
      }
    } catch (_e) { logCatch('desktopLyrics', _e); }
    st.emColors = buildEmColorMap();
    _styleProbe = st;
    return st;
  }

  function currentPayload() {
    const pl = globalThis.playlist || [];
    const idx = typeof globalThis.currentTrackIndex === 'number' ? globalThis.currentTrackIndex : 0;
    const tr = pl[idx] || {};
    const lyr = globalThis.lyrics;
    const i = globalThis.activeLineIndex;
    let l1 = '', l2 = '', words1 = null, words2 = null, trans1 = '', fills = null;
    let curStart = null, nextStart = null;
    const rawSec = audio && Number.isFinite(audio.currentTime) ? audio.currentTime : NaN;
    const playingNow = !!(audio && !audio.paused && !(globalThis.isBuffering));
    const baseMs = (playingNow && Number.isFinite(rawSec))
      ? rawSec * 1000
      : (typeof globalThis.currentTime === 'number' ? globalThis.currentTime : (Number.isFinite(rawSec) ? rawSec * 1000 : 0));
    const tms = baseMs + (globalThis.lyricOffset || 0);
    const rate = (audio && Number.isFinite(audio.playbackRate) && audio.playbackRate > 0) ? audio.playbackRate : 1;
    const sentAt = (typeof performance !== 'undefined' && typeof performance.timeOrigin === 'number')
      ? (performance.timeOrigin + performance.now())
      : Date.now();

    /* ★ 性能（2026-09-20）：words 数组与行文本只随「活动行/歌词对象」变化，按行缓存复用——
       原本每 120ms 重建两行逐字数组是纯浪费（fills 才是逐帧变的量） */
    let _wc = currentPayload._wc || (currentPayload._wc = { line: -1, lyrRef: null });
    if (Array.isArray(lyr) && lyr.length && typeof i === 'number' && i >= 0 && i < lyr.length) {
      if (_wc.line !== i || _wc.lyrRef !== lyr) {
        const cur = lyr[i] || {};
        const nx = lyr[i + 1] || null;
        currentPayload._wc = _wc = {
          line: i, lyrRef: lyr,
          l1: String(cur.original || cur.text || '').trim(),
          words1: Array.isArray(cur.words) && cur.words.length ? cur.words.map(w => ({ text: w.text, start: w.start, end: w.end })) : null,
          l2: nx ? String(nx.original || nx.text || '').trim() : '',
          words2: nx && Array.isArray(nx.words) && nx.words.length ? nx.words.map(w => ({ text: w.text, start: w.start, end: w.end })) : null,
          trans1: String(cur.translation || '').trim(),
          curStart: typeof cur.start === 'number' ? cur.start : null,
          nextStart: nx && typeof nx.start === 'number' ? nx.start : null
        };
      }
      l1 = _wc.l1; words1 = _wc.words1;
      l2 = _wc.l2; words2 = _wc.words2;
      trans1 = _wc.trans1;
      curStart = _wc.curStart; nextStart = _wc.nextStart;
      fills = calcFills(lyr[i], lyr[i + 1] || null, tms);
    }
    return JSON.stringify({
      title: tr.title || '',
      artist: tr.artist || tr.singer || '',
      l1, l2, words1, words2, trans1, fills,
      /* ★ 供桌面歌词窗口做本地 rAF 连续时钟插值：tms=高精度音频时间(ms)，
         rate=倍速，sentAt=发送时刻，curStart/nextStart=上下行起始时间 */
      tms, rate, sentAt, curStart, nextStart,
      playing: playingNow,
      /* ★ 主题色跟随（2s TTL 缓存）：主界面当前主题色随推送带上，桌面歌词按此给逐字高亮上色 */
      themeColor: probeStyles().themeColor || '#E8BE6A',
      /* ★ 字体跟随（2s TTL 缓存）：主界面字体设置变量 → 桌面歌词窗口 */
      fontFamily: probeStyles().fontFamily,
      /* ★ 歌词样式跟随（2s TTL 缓存，与主界面歌词一致）：实测主界面歌词行 font-family / font-size */
      lyricFontFamily: probeStyles().lyricFontFamily,
      lyricFontWeight: probeStyles().lyricFontWeight,
      /* ★ 字号跟随（2s TTL 缓存）：主界面原文行字号 → --fs-main；视觉模式下不加前缀，
           避免它们的 .lrc-original 超大排版字号把桌面歌词"无端放大很多倍" */
      lyricFontSize: probeStyles().lyricFontSize,
      /* ★ 情感词颜色（随样式探测低频重建）：AI 情感词 {word: color}，桌面歌词可按词着色（最多 120 条防泡大） */
      emColors: probeStyles().emColors
    });
  }

  let last = null;
  let _lastStructKey = '';
  let _lastLsWriteAt = 0;
  let _lastIdleKey = '';
  function push(force) {
    try {
      const playingFlag = !!(audio && !audio.paused && !(globalThis.isBuffering));
      const curTimeBucket = audio ? Math.round((audio.currentTime || 0) * 10) : 0;
      const idleKey = `${globalThis.currentTrackIndex}|${globalThis.activeLineIndex}|${curTimeBucket}`;
      /* 暂停且歌/行/进度均未变动时跳过每 120ms 的 JSON.stringify 序列化开销 */
      if (!force && !playingFlag && idleKey === _lastIdleKey && last !== null) return;
      const p = currentPayload();
      if (!force && p === last) {
        if (!playingFlag) _lastIdleKey = idleKey;
        return;
      }
      last = p;
      _lastIdleKey = playingFlag ? '' : idleKey;
      /* ★ 性能（2026-11-19）：高频逐字进度改走非阻塞 BroadcastChannel（零同步磁盘刷写），
         localStorage 仅在切行/切歌/启停或 1.5s 心跳时落盘，消除主窗口每 120ms 的同步 I/O 微卡顿。 */
      if (_dtkBc) {
        try { _dtkBc.postMessage(p); } catch (_e) { logCatch('desktopLyrics', _e); }
      }
      const now = Date.now();
      const structKey = `${globalThis.currentTrackIndex}|${globalThis.activeLineIndex}|${playingFlag ? 1 : 0}`;
      if (force || !_dtkBc || structKey !== _lastStructKey || now - _lastLsWriteAt >= 1500) {
        _lastStructKey = structKey;
        _lastLsWriteAt = now;
        localStorage.setItem(LS_STATE, p);
      }
    } catch (_e) { logCatch('desktopLyrics', _e); }
  }

  let _pushIntervalId = 0;
  function syncPushTimer() {
    if (enabled && !_pushIntervalId) {
      _pushIntervalId = setInterval(() => {
        if (!enabled) { syncPushTimer(); return; }
        push(false);
      }, 100);
    } else if (!enabled && _pushIntervalId) {
      clearInterval(_pushIntervalId);
      _pushIntervalId = 0;
    }
  }
  syncPushTimer();

  /* ---- 启动恢复 ---- */
  refreshBtn();
  if (enabled) {
    /* ★ 注入可能晚到：$invoke 动态解析 + 重试，确保启动时自动恢复也能生效 */
    let itry = 0;
    (function tryLaunch() {
      if (!getInvoke()) {
        if (++itry > 40) return; /* 4s 仍未注入则放弃，等用户点按钮时再触发 */
        setTimeout(tryLaunch, 100);
        return;
      }
      showWin().then(() => push(true));
    })();
  }
})();

/* ==================== 设置 → 界面 → 桌面歌词（字号/字体/情感词） ====================
   写共享 localStorage（aria_dtk_*）→ 歌词窗口 storage 事件实时生效；
   同时落 appSettings.interface.desktopLyrics + saveSettings 持久化。 */

/* ★ 字体值解析（2026-09-22 修复「桌面歌词字体只有黑体/宋体生效」）：
   设置下拉存的是短键（serif/kai/hei/fangsong/mono/custom_*），而歌词窗口
   （lyrics.html）把 aria_dtk_fontfamily 的值**直接当 CSS font-family** 用——
   短键不是合法字体名，只有恰好合法的值（serif→衬线=宋体观感）才生效。
   这里统一把短键解析成完整字体栈；旧版完整串原样透传（向后兼容）。 */
const DTK_FAMILY_MAP = {
    serif: "'Noto Serif SC', 'SimSun', 'Songti SC', serif",
    kai: "'KaiTi', 'STKaiti', 'Kaiti SC', serif",
    hei: "'SimHei', 'Microsoft YaHei', 'PingFang SC', sans-serif",
    fangsong: "'FangSong', 'STFangsong', serif",
    mono: "Consolas, 'JetBrains Mono', 'Courier New', monospace"
};
function resolveDtkFontFamily(val, customFonts) {
    if (!val || val === 'default' || val === 'inherit') return null;
    if (DTK_FAMILY_MAP[val]) return DTK_FAMILY_MAP[val];
    if (customFonts && customFonts[val] && customFonts[val].family) {
        return `'${customFonts[val].family}', sans-serif`;
    }
    /* 旧版存过完整串（含逗号/引号）或未知值：原样透传，交给浏览器解析 */
    return val;
}

function resolveDtkFontMeta(val, customFonts) {
    const familyCss = resolveDtkFontFamily(val, customFonts);
    const cf = customFonts && val && customFonts[val] ? customFonts[val] : null;
    const url = (cf && cf.url) ? String(cf.url) : '';
    const isVf = cf
        ? /(^|[-_.\s])vf([-_.\s]|$)|variable/i.test(`${cf.label || ''} ${cf.family || ''} ${cf.fileName || ''}`)
        : false;
    return { familyCss, url, isVf };
}

function syncDesktopLyricsFont(val, customFonts) {
    const fonts = customFonts || (typeof window !== 'undefined' && window.customFonts) || null;
    const meta = resolveDtkFontMeta(val, fonts);
    try {
        if (meta.familyCss) {
            localStorage.setItem('aria_dtk_fontfamily', meta.familyCss);
            if (meta.url) localStorage.setItem('aria_dtk_fonturl', meta.url);
            else localStorage.removeItem('aria_dtk_fonturl');
            if (meta.isVf) localStorage.setItem('aria_dtk_fontvf', '1');
            else localStorage.removeItem('aria_dtk_fontvf');
        } else {
            localStorage.removeItem('aria_dtk_fontfamily');
            localStorage.removeItem('aria_dtk_fonturl');
            localStorage.removeItem('aria_dtk_fontvf');
        }
        if (typeof BroadcastChannel !== 'undefined') {
            const bc = new BroadcastChannel('aria_dtk_sync');
            bc.postMessage('__dtk_settings__');
            bc.close();
        }
    } catch (e) {
        logCatch('desktopLyrics', e);
    }
    return meta;
}
export { resolveDtkFontFamily, resolveDtkFontMeta, syncDesktopLyricsFont };

function initDtkSettingsRows(secEl) {
    const root = secEl || document.querySelector('[data-section="lyrics"]') || document.querySelector('[data-section="interface"]');
    if (!root || root.dataset.dtkBound === '1') return;
    if (!root.querySelector('[data-var="dlFontSize"]')) return;
    root.dataset.dtkBound = '1';
    const dls = appSettings.interface.desktopLyrics ||
        (appSettings.interface.desktopLyrics = { fontSize: 34, fontFamily: 'default', emotionWords: true });

    const persist = () => {
        try {
            localStorage.setItem('aria_dtk_fontsize', String(dls.fontSize || 34));
            syncDesktopLyricsFont(dls.fontFamily, (typeof window !== 'undefined' && window.customFonts) || null);
            localStorage.setItem('aria_dtk_emwords', dls.emotionWords === false ? '0' : '1');
            if (typeof BroadcastChannel !== 'undefined') {
                const bc = new BroadcastChannel('aria_dtk_sync');
                bc.postMessage('__dtk_settings__');
                bc.close();
            }
            saveSettings();
        } catch (e) { logCatch('desktopLyrics', e); }
    };

    /* 字号滑杆 */
    const slider = root.querySelector('[data-var="dlFontSize"]');
    if (slider) {
        slider.value = String(dls.fontSize || 34);
        const valEl = root.querySelector('[data-val="dlFontSize"]');
        if (valEl) valEl.textContent = (dls.fontSize || 34) + 'px';
        slider.addEventListener('input', () => {
            dls.fontSize = parseInt(slider.value, 10) || 34;
            if (valEl) valEl.textContent = slider.value + 'px';
            persist();
        });
    }

    /* 字体下拉：若 215-multilang-fonts 已就绪，交由 __ariaRefreshFontDropdown 用 mountDropdown 统一接管（含自定义与本地磁盘字体） */
    if (typeof window !== 'undefined' && typeof window.__ariaRefreshFontDropdown === 'function') {
        try { window.__ariaRefreshFontDropdown(); } catch (e) { logCatch('desktopLyrics', e); }
    } else {
        const dd = root.querySelector('.setting-dropdown[data-var="dlFontFamily"]');
        if (dd) {
            const trigger = dd.querySelector('.setting-dropdown-trigger');
            const items = [...dd.querySelectorAll('.setting-dropdown-item')];
            const saved = dls.fontFamily || 'default';
            const sel = items.find(x => x.dataset.value === saved);
            if (sel && trigger) {
                items.forEach(x => x.classList.remove('selected'));
                sel.classList.add('selected');
                trigger.textContent = sel.textContent;
            }
            if (trigger && !trigger._ariaToggleBound) {
                trigger._ariaToggleBound = true;
                trigger.addEventListener('click', (e) => {
                    e.stopPropagation();
                    dd.classList.toggle('open');
                });
            }
            items.forEach(it => it.addEventListener('click', () => {
                dls.fontFamily = it.dataset.value;
                items.forEach(x => x.classList.remove('selected'));
                it.classList.add('selected');
                if (trigger) trigger.textContent = it.textContent;
                dd.classList.remove('open');
                persist();
            }));
        }
    }

    /* 情感词开关 */
    const tg = root.querySelector('[data-var="dlEmotionWords"]');
    if (tg) {
        tg.classList.toggle('on', dls.emotionWords !== false);
        tg.addEventListener('click', () => {
            dls.emotionWords = !(dls.emotionWords !== false);
            tg.classList.toggle('on', dls.emotionWords !== false);
            persist();
        });
    }
}

initDtkSettingsRows();
registerSettingsHook('lyrics', {
    id: 'desktop-lyrics',
    order: 20,
    onMount: (secEl) => initDtkSettingsRows(secEl),
});
