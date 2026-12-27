/* ============================================================
 * app/331-addons-manager.js — 按需扩展组件、应用内更新与桌面系统桥
 *
 * 1. 「设置 → 性能与存储」底部：按需扩展包与 AI 模型（/api/addons/*）
 * 2. 「设置 → 快捷键与关于」：
 *    · 软件更新卡片（/api/update/check|status|download|cancel|launch）
 *    · Windows 全局系统快捷键开关与对照表（Tauri set_global_hotkeys_enabled）
 * 3. Tauri 运行时桥：
 *    · 监听 `aria://global-hotkey` 事件派发播放/切歌/音量/桌面歌词
 *    · 轮询 `/api/local-music/poll-external` 承接双击或单实例转发的本地音频文件
 * ============================================================ */
import { registerSettingsHook } from '../core/settingsRegistry.js';
import { logCatch } from '../services/log.js';
import { esc } from '../utils/formatters.js';
import { nextBtn, playBtn, prevBtn } from './30-dom-refs.js';
import { updateVolume } from './70-audio-engine.js';
import { loadTrack } from './95-track-loading.js';
import { setHint } from './120-search-results.js';
import { saveSettings } from './180-boot-config.js';
import { openExternalUrl } from './200-settings-panel.js';
import { openOverlay, closeOverlay } from '../ui/overlay.js';
import { state } from '../infrastructure/state.js';

const TAG = 'addons';
let _pollTimer = 0;
let _mounted = false;
let _aboutMounted = false;
let _updatePollTimer = 0;
let _lastUpdateInfo = null;
let _hotkeyListenerAttached = false;
let _hotkeyStatus = { supported: false, enabled: true, registered: 0, bindings: [] };

function isEn() {
  try {
    const g = /** @type {any} */ (globalThis);
    return Boolean(g.AriaI18n && g.AriaI18n.getLanguage && g.AriaI18n.getLanguage() === 'en-US');
  } catch (e) {
    logCatch(TAG, e);
    return false;
  }
}

function getTauriCore() {
  try {
    const t = typeof window !== 'undefined' ? /** @type {any} */ (window).__TAURI__ : null;
    return (t && t.core && typeof t.core.invoke === 'function') ? t.core : null;
  } catch (e) {
    logCatch(TAG, e);
    return null;
  }
}

function getTauriEvent() {
  try {
    const t = typeof window !== 'undefined' ? /** @type {any} */ (window).__TAURI__ : null;
    return (t && t.event && typeof t.event.listen === 'function') ? t.event : null;
  } catch (e) {
    logCatch(TAG, e);
    return null;
  }
}

function fmtSize(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

function fmtSpeed(bps) {
  const n = Number(bps) || 0;
  if (n <= 0) return '';
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB/s`;
  return `${Math.round(n / 1024)} KB/s`;
}

/* ==================== 1. 按需扩展组件 ==================== */

function ensureHost() {
  let box = document.getElementById('ariaAddonsCard');
  if (box) return box;
  const anchor = document.getElementById('setStorageRefresh');
  const perfSection = (anchor && anchor.closest('.settings-section'))
    || document.getElementById('tab-performance')
    || document.querySelector('[data-settings-section="performance"]');
  if (!perfSection) return null;

  box = document.createElement('div');
  box.id = 'ariaAddonsCard';
  box.className = 'settings-group aria-meta-group';
  const en = isEn();
  box.innerHTML =
    `<div class="settings-group-title">${esc(en ? 'On-Demand Components & AI Models' : '按需组件与 AI 模型')}</div>` +
    `<div class="setting-desc aria-meta-desc">${esc(en
      ? 'Downloaded from GitHub Releases / HuggingFace mirrors into local cache and cached for offline use.'
      : '通过 GitHub Releases 与 HuggingFace 国内镜像按需下载并校验落盘，安装后可离线使用，随时可卸载清理。')}</div>` +
    '<div id="ariaAddonsList" class="aria-addon-list"></div>';
  perfSection.appendChild(box);
  return box;
}

function renderList(addons) {
  const listEl = document.getElementById('ariaAddonsList');
  if (!listEl) return;
  const en = isEn();
  let anyActive = false;

  listEl.innerHTML = (addons || []).map((a) => {
    const busy = a.status === 'downloading' || a.status === 'extracting';
    if (busy) anyActive = true;
    const nm = en ? (a.nameEn || a.name) : a.name;
    const ds = en ? (a.descEn || a.desc) : a.desc;
    const pct = Math.round((Number(a.progress) || 0) * 100);
    let metaText = fmtSize(a.sizeBytes);
    if (a.bundled) metaText = en ? 'Bundled' : '已内置';
    else if (a.installed) metaText = `${en ? 'Installed' : '已安装'} · ${fmtSize(a.diskBytes || a.sizeBytes)}`;
    else if (a.status === 'downloading') {
      const spd = fmtSpeed(a.speedBps);
      metaText = `${en ? 'Downloading' : '下载中'} ${pct}%${spd ? ' · ' + spd : ''}${a.mirror ? ' (' + a.mirror + ')' : ''}`;
    } else if (a.status === 'extracting') {
      metaText = en ? 'Verifying & extracting…' : '校验并解压中…';
    } else if (a.status === 'error' && a.error) {
      metaText = `${en ? 'Failed' : '失败'}: ${a.error}`;
    }

    let actionBtn;
    if (a.bundled) {
      actionBtn = `<span class="aria-addon-ready">${esc(en ? 'Ready' : '可用')}</span>`;
    } else if (busy) {
      actionBtn = `<button type="button" class="setting-btn" data-addon-cancel="${esc(a.id)}">${esc(en ? 'Cancel' : '取消')}</button>`;
    } else if (a.installed) {
      actionBtn = `<button type="button" class="setting-btn danger" data-addon-remove="${esc(a.id)}">${esc(en ? 'Remove' : '卸载')}</button>`;
    } else {
      actionBtn = `<button type="button" class="setting-btn primary" data-addon-install="${esc(a.id)}">${esc(en ? 'Download' : '下载安装')}</button>`;
    }

    const barHtml = busy
      ? `<div class="aria-updater-progress"><div class="aria-updater-progress-fill" style="width:${pct}%"></div></div>`
      : '';

    return (
      '<div class="aria-addon-row">' +
        '<div class="aria-meta-info">' +
          `<div class="setting-label aria-meta-title">${esc(nm)}</div>` +
          `<div class="setting-desc aria-meta-sub">${esc(ds)}</div>` +
          `<div class="aria-addon-meta">${esc(metaText)}</div>` +
          barHtml +
        '</div>' +
        `<div class="aria-meta-actions">${actionBtn}</div>` +
      '</div>'
    );
  }).join('');

  listEl.querySelectorAll('[data-addon-install]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-addon-install') || '';
      void postAction('/api/addons/install', { id });
    });
  });
  listEl.querySelectorAll('[data-addon-cancel]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-addon-cancel') || '';
      void postAction('/api/addons/cancel', { id });
    });
  });
  listEl.querySelectorAll('[data-addon-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-addon-remove') || '';
      void postAction('/api/addons/remove', { id });
    });
  });

  if (anyActive && !_pollTimer) {
    _pollTimer = window.setInterval(() => { void refreshAddons(); }, 700);
  } else if (!anyActive && _pollTimer) {
    window.clearInterval(_pollTimer);
    _pollTimer = 0;
  }
}

async function postAction(url, body) {
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    await refreshAddons();
  } catch (e) {
    logCatch(TAG, e);
  }
}

export async function refreshAddons() {
  if (!ensureHost()) return;
  try {
    const res = await fetch('/api/addons/list');
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.ok && Array.isArray(data.addons)) {
      renderList(data.addons);
    }
  } catch (e) {
    logCatch(TAG, e);
  }
}

/* ==================== 2. 软件更新 + Windows 全局系统快捷键（About 节） ==================== */

function findAboutSection() {
  const chip = document.getElementById('aboutVersionChip');
  if (chip) {
    const sec = chip.closest('.settings-section');
    if (sec) return sec;
  }
  return document.getElementById('tab-about')
    || document.querySelector('.settings-section[data-section="about"]')
    || document.querySelector('[data-settings-section="about"]');
}

function ensureUpdaterHost() {
  let box = document.getElementById('ariaUpdaterCard');
  if (box) return box;
  const aboutSec = findAboutSection();
  if (!aboutSec) return null;

  box = document.createElement('div');
  box.id = 'ariaUpdaterCard';
  box.className = 'settings-group aria-meta-group';
  const anchor = document.getElementById('aboutVersionChip')?.closest('.about-content');
  if (anchor && anchor.parentElement === aboutSec) {
    aboutSec.insertBefore(box, anchor);
  } else {
    aboutSec.appendChild(box);
  }
  return box;
}

function formatInlineMarkdown(escapedLine) {
  let s = escapedLine;
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)"'<>]+)\)/g, (_m, label, url) => (
    // eslint-disable-next-line aria/no-unescaped-html -- 调用方已先对整行执行 esc()，且 URL 限定为 https?:// 且排除引号与尖括号
    `<a class="aria-changelog-link" href="${url}" target="_blank" rel="noopener noreferrer" data-external-link="1">${label}</a>`
  ));
  s = s.replace(/`([^`]+)`/g, '<code class="aria-changelog-code">$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  return s;
}

function renderReleaseNotesHtml(rawNotes, en) {
  const src = String(rawNotes || '').replace(/\r\n/g, '\n').trim();
  if (!src) {
    return `<div class="aria-changelog-empty">${esc(en ? 'No release notes were provided for this version. You can open GitHub Releases to inspect the full changelog.' : '暂无详细更新日志内容，可点击下方按钮在浏览器中打开 GitHub Releases 查看完整记录。')}</div>`;
  }
  const lines = src.split('\n');
  const out = [];
  let inList = false;
  const closeList = () => {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  };
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      closeList();
      out.push(`<div class="aria-changelog-h">${formatInlineMarkdown(esc(heading[2]))}</div>`);
      continue;
    }
    const bullet = line.match(/^[-*•]\s+(.*)$/);
    if (bullet) {
      if (!inList) {
        out.push('<ul class="aria-changelog-ul">');
        inList = true;
      }
      out.push(`<li>${formatInlineMarkdown(esc(bullet[1]))}</li>`);
      continue;
    }
    closeList();
    out.push(`<p class="aria-changelog-p">${formatInlineMarkdown(esc(line))}</p>`);
  }
  closeList();
  return out.join('');
}

function formatPublishedDate(rawDate) {
  const s = String(rawDate || '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : s;
}

function openChangelogModal(initialInfo) {
  const en = isEn();
  const prevOverlay = document.getElementById('ariaChangelogOverlay');
  if (prevOverlay) closeOverlay(prevOverlay, null);

  const overlay = document.createElement('div');
  overlay.id = 'ariaChangelogOverlay';
  overlay.className = 'aria-dialog-overlay';

  const dialog = document.createElement('div');
  dialog.className = 'aria-dialog aria-changelog-dialog';
  dialog.innerHTML =
    '<div class="aria-changelog-head">' +
      '<div>' +
        `<div class="aria-dialog-title">${esc(en ? 'Release Notes' : '更新日志')}</div>` +
        '<div class="aria-changelog-meta" id="ariaChangelogMeta"></div>' +
      '</div>' +
      `<button type="button" class="search-close aria-changelog-close" id="ariaChangelogCloseX" aria-label="${esc(en ? 'Close' : '关闭')}">` +
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
      '</button>' +
    '</div>' +
    '<div class="aria-changelog-body" id="ariaChangelogBody"></div>' +
    '<div class="aria-dialog-actions aria-changelog-actions">' +
      `<button type="button" class="aria-dialog-btn" id="ariaChangelogBrowserBtn" hidden>${esc(en ? 'Open in Browser' : '在浏览器中打开')}</button>` +
      `<button type="button" class="aria-dialog-btn primary" id="ariaChangelogDoneBtn">${esc(en ? 'Close' : '关闭')}</button>` +
    '</div>';

  overlay.appendChild(dialog);
  document.body.appendChild(overlay);
  document.body.classList.add('aria-dialog-open');

  const metaEl = dialog.querySelector('#ariaChangelogMeta');
  const bodyEl = dialog.querySelector('#ariaChangelogBody');
  const browserBtn = /** @type {HTMLButtonElement|null} */ (dialog.querySelector('#ariaChangelogBrowserBtn'));
  const doneBtn = dialog.querySelector('#ariaChangelogDoneBtn');
  const closeX = dialog.querySelector('#ariaChangelogCloseX');

  let activeUrl = '';
  const paint = (data, loading = false) => {
    const info = data || {};
    const ver = info.latestVersion || info.currentVersion || '3.1.0';
    const cur = info.currentVersion || '3.1.0';
    const dateStr = formatPublishedDate(info.publishedAt);
    const pills = [`<span class="aria-changelog-pill is-ver">${esc(`v${ver}`)}</span>`];
    if (info.hasUpdate) {
      pills.push(`<span class="aria-changelog-pill is-new">${esc(en ? `Update from v${cur}` : `新版本（当前 v${cur}）`)}</span>`);
    } else if (info.ok) {
      pills.push(`<span class="aria-changelog-pill">${esc(en ? 'Current Version' : '当前版本')}</span>`);
    }
    if (dateStr) {
      pills.push(`<span class="aria-changelog-pill">${esc(`${en ? 'Released' : '发布日期'} ${dateStr}`)}</span>`);
    }
    if (metaEl) metaEl.innerHTML = pills.join('');
    if (bodyEl) {
      if (loading) {
        bodyEl.innerHTML = `<div class="aria-changelog-empty">${esc(en ? 'Loading release notes…' : '正在获取更新日志…')}</div>`;
      } else {
        bodyEl.innerHTML = renderReleaseNotesHtml(info.notes, en);
      }
    }
    activeUrl = info.releaseUrl || `https://github.com/zsjsll114/Aria/releases/tag/v${ver}`;
    if (browserBtn) browserBtn.hidden = !activeUrl;
  };

  browserBtn?.addEventListener('click', () => {
    if (activeUrl) openExternalUrl(activeUrl);
  });
  doneBtn?.addEventListener('click', () => closeOverlay(overlay, null));
  closeX?.addEventListener('click', () => closeOverlay(overlay, null));

  openOverlay(overlay, {
    shell: '.aria-dialog',
    labelledBy: '.aria-dialog-title',
    escClose: true,
    backdropClose: true,
    cancelResult: null,
    onClose: () => {
      if (!document.querySelector('.aria-dialog-overlay')) {
        document.body.classList.remove('aria-dialog-open');
      }
    },
  });

  const snap = initialInfo || _lastUpdateInfo || {};
  const needsFetch = !snap.notes && !snap.ok;
  paint(snap, needsFetch);
  if (needsFetch) {
    void checkForUpdates({ force: false, silent: true }).then((fresh) => {
      if (!overlay.isConnected) return;
      paint(fresh || snap, false);
    });
  }
}

function renderUpdaterCard(info) {
  const box = ensureUpdaterHost();
  if (!box) return;
  const en = isEn();
  const data = info || _lastUpdateInfo || {};
  const dl = (data && data.download) || {};
  const curVer = data.currentVersion || '3.1.0';
  const latestVer = data.latestVersion || curVer;
  const checking = Boolean(data._checking);
  const downloading = dl.status === 'downloading';
  const ready = dl.status === 'ready';
  const hasUpdate = Boolean(data.hasUpdate);
  const pct = Math.round((Number(dl.progress) || 0) * 100);

  let statusLine;
  if (checking) {
    statusLine = en ? 'Checking GitHub Releases…' : '正在检查最新版本…';
  } else if (downloading) {
    const spd = fmtSpeed(dl.speedBps);
    statusLine = `${en ? 'Downloading installer' : '正在下载安装包'} ${pct}%${spd ? ' · ' + spd : ''}${dl.mirror ? ' (' + dl.mirror + ')' : ''}`;
  } else if (ready) {
    statusLine = en
      ? `Installer ready (${dl.fileName || 'Aria-Setup.exe'}). Click to install & restart.`
      : `更新包已就绪（${dl.fileName || 'Aria-Setup.exe'}），点击即可启动安装并自动退出旧版。`;
  } else if (data.ok === false && data.error) {
    statusLine = `${en ? 'Check failed' : '检查失败'}: ${data.error}`;
  } else if (hasUpdate) {
    const sz = data.assets && data.assets.setupExe && data.assets.setupExe.sizeBytes
      ? ` · ${fmtSize(data.assets.setupExe.sizeBytes)}`
      : '';
    statusLine = en
      ? `New version v${latestVer} available (current v${curVer})${sz}`
      : `发现新版本 v${latestVer}（当前 v${curVer}）${sz}`;
  } else if (data.ok) {
    statusLine = en
      ? `You are up to date (v${curVer})`
      : `当前已是最新版本（v${curVer}）`;
  } else {
    statusLine = en
      ? `Current version v${curVer} · Check GitHub Releases with mirror acceleration`
      : `当前版本 v${curVer} · 支持国内镜像断点续传下载安装包`;
  }

  const actions = [];
  if (downloading) {
    actions.push(`<button type="button" class="setting-btn" id="ariaUpdateCancelBtn">${esc(en ? 'Cancel' : '取消下载')}</button>`);
  } else if (ready) {
    actions.push(`<button type="button" class="setting-btn primary" id="ariaUpdateLaunchBtn">${esc(en ? 'Install & Restart' : '立即安装并重启')}</button>`);
  } else {
    actions.push(`<button type="button" class="setting-btn${hasUpdate ? '' : ' primary'}" id="ariaUpdateCheckBtn"${checking ? ' disabled' : ''}>${esc(checking ? (en ? 'Checking…' : '检查中…') : (en ? 'Check for Updates' : '检查更新'))}</button>`);
    if (hasUpdate && data.assets && data.assets.setupExe && data.assets.setupExe.name) {
      actions.push(`<button type="button" class="setting-btn primary" id="ariaUpdateDownloadBtn">${esc(en ? 'Download Update' : '下载更新')}</button>`);
    }
  }
  if (data.releaseUrl || data.notes || data.ok) {
    actions.push(`<button type="button" class="setting-btn" id="ariaUpdateNotesBtn">${esc(en ? 'Release Notes' : '查看更新日志')}</button>`);
  }

  const barHtml = downloading
    ? `<div class="aria-updater-progress"><div class="aria-updater-progress-fill" style="width:${pct}%"></div></div>`
    : '';
  const notesPreview = (hasUpdate && data.notes)
    ? `<div class="aria-updater-notes-preview">${esc(String(data.notes).slice(0, 320))}</div>`
    : '';

  box.innerHTML =
    `<div class="settings-group-title">${esc(en ? 'Software Updates' : '版本与更新')}</div>` +
    '<div class="aria-meta-row">' +
      '<div class="aria-meta-info">' +
        `<div class="setting-label aria-meta-title">${esc(`Aria v${curVer}`)}</div>` +
        `<div class="setting-desc aria-meta-sub">${esc(statusLine)}</div>` +
      '</div>' +
      `<div class="aria-meta-actions">${actions.join('')}</div>` +
    '</div>' +
    barHtml +
    notesPreview;

  document.getElementById('ariaUpdateCheckBtn')?.addEventListener('click', () => {
    void checkForUpdates({ force: true, silent: false });
  });
  document.getElementById('ariaUpdateDownloadBtn')?.addEventListener('click', () => {
    void startUpdateDownload();
  });
  document.getElementById('ariaUpdateCancelBtn')?.addEventListener('click', () => {
    void cancelUpdateDownload();
  });
  document.getElementById('ariaUpdateLaunchBtn')?.addEventListener('click', () => {
    void launchDownloadedUpdate();
  });
  document.getElementById('ariaUpdateNotesBtn')?.addEventListener('click', () => {
    openChangelogModal(_lastUpdateInfo);
  });

  if (downloading && !_updatePollTimer) {
    _updatePollTimer = window.setInterval(() => { void pollUpdateStatus(); }, 700);
  } else if (!downloading && _updatePollTimer) {
    window.clearInterval(_updatePollTimer);
    _updatePollTimer = 0;
  }
}

export async function checkForUpdates(opts = {}) {
  const force = Boolean(opts && opts.force);
  const silent = Boolean(opts && opts.silent);
  if (!silent) {
    renderUpdaterCard({ ...(_lastUpdateInfo || {}), _checking: true });
  }
  try {
    const res = await fetch(`/api/update/check${force ? '?force=1' : ''}`);
    if (!res.ok) return null;
    const data = await res.json();
    _lastUpdateInfo = data;
    if (!silent || document.getElementById('ariaUpdaterCard')) {
      renderUpdaterCard(data);
    }
    if (silent && data && data.ok && data.hasUpdate && typeof setHint === 'function') {
      const msg = isEn()
        ? `Aria v${data.latestVersion} is available in Settings → About`
        : `发现 Aria 新版本 v${data.latestVersion}，可在「设置 → 关于」一键更新`;
      setHint(msg);
    }
    return data;
  } catch (e) {
    logCatch(TAG, e);
    if (!silent) {
      renderUpdaterCard({ ok: false, error: String(e && e.message ? e.message : e) });
    }
    return null;
  }
}

async function pollUpdateStatus() {
  try {
    const res = await fetch('/api/update/status');
    if (!res.ok) return;
    const st = await res.json();
    if (st && st.ok) {
      _lastUpdateInfo = {
        ...(_lastUpdateInfo || {}),
        currentVersion: st.currentVersion || (_lastUpdateInfo && _lastUpdateInfo.currentVersion) || '3.1.0',
        download: st.download || {},
      };
      renderUpdaterCard(_lastUpdateInfo);
    }
  } catch (e) {
    logCatch(TAG, e);
  }
}

async function startUpdateDownload() {
  try {
    const res = await fetch('/api/update/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    if (data && data.download) {
      _lastUpdateInfo = { ...(_lastUpdateInfo || {}), download: data.download };
      renderUpdaterCard(_lastUpdateInfo);
    } else if (data && data.err && typeof setHint === 'function') {
      setHint(String(data.err));
    }
  } catch (e) {
    logCatch(TAG, e);
  }
}

async function cancelUpdateDownload() {
  try {
    await fetch('/api/update/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    await pollUpdateStatus();
  } catch (e) {
    logCatch(TAG, e);
  }
}

async function launchDownloadedUpdate() {
  try {
    const res = await fetch('/api/update/launch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    if (data && data.ok) {
      if (typeof setHint === 'function') {
        setHint(isEn() ? 'Launching installer… Aria will exit shortly.' : '正在启动安装程序，Aria 即将自动退出…');
      }
    } else if (data && data.err && typeof setHint === 'function') {
      setHint(String(data.err));
    }
  } catch (e) {
    logCatch(TAG, e);
  }
}

/* ==================== 3. Windows 全局系统快捷键 ==================== */

function readGlobalHotkeyPref() {
  try {
    const cfg = /** @type {any} */ (globalThis).appSettings;
    if (cfg && cfg.interface && typeof cfg.interface.globalHotkeys === 'boolean') {
      return cfg.interface.globalHotkeys;
    }
  } catch (e) {
    logCatch(TAG, e);
  }
  return true;
}

function writeGlobalHotkeyPref(enabled) {
  try {
    const g = /** @type {any} */ (globalThis);
    if (g.appSettings) {
      if (!g.appSettings.interface) g.appSettings.interface = {};
      g.appSettings.interface.globalHotkeys = Boolean(enabled);
      saveSettings();
    }
  } catch (e) {
    logCatch(TAG, e);
  }
}

function dispatchGlobalHotkeyAction(action) {
  try {
    if (action === 'play_pause') {
      playBtn?.click();
    } else if (action === 'next') {
      nextBtn?.click();
    } else if (action === 'prev') {
      prevBtn?.click();
    } else if (action === 'toggle_desktop_lyrics') {
      document.getElementById('desktopLyricsBtn')?.click();
    } else if (action === 'vol_up' || action === 'vol_down') {
      const cur = Math.round(typeof globalThis !== 'undefined' && Number.isFinite(Number(globalThis.volume))
        ? Number(globalThis.volume)
        : (Number.isFinite(Number(state && state.volume)) ? Number(state.volume) : 80));
      const nextVol = Math.max(0, Math.min(100, cur + (action === 'vol_up' ? 5 : -5)));
      updateVolume(nextVol);
    }
  } catch (e) {
    logCatch(TAG, e);
  }
}

const HOTKEY_LABELS = {
  play_pause: { zh: '播放 / 暂停', en: 'Play / Pause' },
  next: { zh: '下一曲', en: 'Next Track' },
  prev: { zh: '上一曲', en: 'Previous Track' },
  toggle_desktop_lyrics: { zh: '开关桌面歌词', en: 'Toggle Desktop Lyrics' },
  vol_up: { zh: '增大音量', en: 'Volume Up' },
  vol_down: { zh: '降低音量', en: 'Volume Down' },
};

function renderGlobalHotkeyCard() {
  if (!_hotkeyStatus || !_hotkeyStatus.supported) return;
  const aboutSec = findAboutSection();
  if (!aboutSec) return;
  let box = document.getElementById('ariaSystemHotkeysCard');
  if (!box) {
    box = document.createElement('div');
    box.id = 'ariaSystemHotkeysCard';
    box.className = 'settings-group aria-meta-group';
    const updater = document.getElementById('ariaUpdaterCard');
    if (updater && updater.parentElement === aboutSec) {
      aboutSec.insertBefore(box, updater);
    } else {
      aboutSec.appendChild(box);
    }
  }
  const en = isEn();
  const enabled = Boolean(_hotkeyStatus.enabled);
  const regCount = Number(_hotkeyStatus.registered) || 0;
  const bindings = Array.isArray(_hotkeyStatus.bindings) ? _hotkeyStatus.bindings : [];

  box.innerHTML =
    `<div class="settings-group-title">${esc(en ? 'System-Wide Global Hotkeys' : '系统级后台热键')}</div>` +
    `<div class="setting-desc aria-meta-desc">${esc(en
      ? 'Works even when Aria is minimized or running behind other apps/games.'
      : '即使 Aria 最小化或处于其他窗口/游戏后台，也可直接切歌与控音。')}</div>` +
    '<div class="aria-meta-row">' +
      '<div class="aria-meta-info">' +
        `<div class="setting-label aria-meta-title">${esc(en ? 'Enable Windows Global Hotkeys' : '启用 Windows 系统级热键')}</div>` +
        `<div class="setting-desc aria-meta-sub">${esc(enabled
          ? (en ? `Active (${regCount} shortcuts registered)` : `已启用（已注册 ${regCount} 组系统热键）`)
          : (en ? 'Disabled' : '已关闭'))}</div>` +
      '</div>' +
      '<div class="aria-meta-actions">' +
        `<button type="button" class="setting-btn${enabled ? '' : ' primary'}" id="ariaToggleGlobalHotkeysBtn">${esc(enabled ? (en ? 'Disable' : '关闭') : (en ? 'Enable' : '开启'))}</button>` +
      '</div>' +
    '</div>' +
    (bindings.length
      ? '<div class="aria-hotkey-grid">' +
        bindings.map((b) => {
          const lb = HOTKEY_LABELS[b.action];
          const text = lb ? (en ? lb.en : lb.zh) : String(b.action || '');
          return `<div class="aria-hotkey-chip"><span>${esc(text)}</span><code class="aria-hotkey-kbd">${esc(b.shortcut || '')}</code></div>`;
        }).join('') +
      '</div>'
      : '');

  document.getElementById('ariaToggleGlobalHotkeysBtn')?.addEventListener('click', () => {
    void toggleGlobalHotkeys(!_hotkeyStatus.enabled);
  });
}

async function toggleGlobalHotkeys(nextEnabled) {
  const core = getTauriCore();
  if (!core) return;
  try {
    const res = await core.invoke('set_global_hotkeys_enabled', { enabled: Boolean(nextEnabled) });
    writeGlobalHotkeyPref(Boolean(nextEnabled));
    if (res && typeof res === 'object') {
      _hotkeyStatus = {
        ..._hotkeyStatus,
        enabled: Boolean(res.enabled),
        registered: Number(res.registered) || 0,
      };
    }
    renderGlobalHotkeyCard();
  } catch (e) {
    logCatch(TAG, e);
  }
}

async function initDesktopSystemBridge() {
  /* 延迟等待 Tauri 注入（远程 URL 下 __TAURI__ 可能晚到几百毫秒） */
  let core = null;
  for (let i = 0; i < 10; i++) {
    core = getTauriCore();
    if (core) break;
    await new Promise((r) => setTimeout(r, 350));
  }
  if (!core) return;

  try {
    const st = await core.invoke('get_global_hotkeys_status');
    if (st && typeof st === 'object') {
      _hotkeyStatus = {
        supported: Boolean(st.supported),
        enabled: Boolean(st.enabled),
        registered: Number(st.registered) || 0,
        bindings: Array.isArray(st.bindings) ? st.bindings : [],
      };
    }
    if (_hotkeyStatus.supported) {
      const wanted = readGlobalHotkeyPref();
      if (wanted !== _hotkeyStatus.enabled) {
        const res = await core.invoke('set_global_hotkeys_enabled', { enabled: wanted });
        if (res && typeof res === 'object') {
          _hotkeyStatus.enabled = Boolean(res.enabled);
          _hotkeyStatus.registered = Number(res.registered) || 0;
        }
      }
      renderGlobalHotkeyCard();
    }
  } catch (e) {
    logCatch(TAG, e);
  }

  if (!_hotkeyListenerAttached) {
    const ev = getTauriEvent();
    if (ev) {
      _hotkeyListenerAttached = true;
      ev.listen('aria://global-hotkey', (event) => {
        const action = event && event.payload && event.payload.action;
        if (typeof action === 'string') dispatchGlobalHotkeyAction(action);
      }).catch((e) => logCatch(TAG, e));
    }
  }

  /* 单实例 / 双击音频文件外部打开队列轮询 */
  const pollExternal = async () => {
    if (document.hidden) return;
    try {
      const res = await fetch('/api/local-music/poll-external');
      if (!res.ok) return;
      const data = await res.json();
      if (!data || !data.ok || !Array.isArray(data.items) || !data.items.length) return;
      const pl = /** @type {any} */ (globalThis).playlist;
      if (!Array.isArray(pl)) return;
      let lastIdx = -1;
      for (const item of data.items) {
        if (!item || !item.url) continue;
        pl.push({
          title: item.name || item.filename || '本地音频',
          artist: isEn() ? 'Local File' : '本地文件',
          url: item.url,
          source: 'local',
          id: item.token || '',
        });
        lastIdx = pl.length - 1;
      }
      if (lastIdx >= 0) {
        loadTrack(lastIdx);
      }
    } catch (e) {
      logCatch(TAG, e);
    }
  };

  void pollExternal();
  window.addEventListener('focus', () => { void pollExternal(); });
  window.setInterval(() => { void pollExternal(); }, 2500);
}

/* ==================== 4. 挂载设置钩子与静默检查 ==================== */

if (typeof document !== 'undefined') {
  registerSettingsHook('performance', {
    id: 'addons-manager',
    order: 20,
    onMount: () => {
      if (_mounted) return;
      _mounted = true;
      void refreshAddons();
    },
    onShow: () => {
      void refreshAddons();
    },
  });

  registerSettingsHook('about', {
    id: 'updater-and-hotkeys',
    order: 15,
    onMount: () => {
      if (_aboutMounted) return;
      _aboutMounted = true;
      renderGlobalHotkeyCard();
      renderUpdaterCard(_lastUpdateInfo);
      void pollUpdateStatus();
    },
    onShow: () => {
      renderGlobalHotkeyCard();
      renderUpdaterCard(_lastUpdateInfo);
      void pollUpdateStatus();
    },
  });

  if (typeof window !== 'undefined') {
    const isWallpaper = /[?&]wallpaper=1(?:&|$)/.test(window.location.search || '');
    if (!isWallpaper) {
      void initDesktopSystemBridge();
      /* 启动 12 秒后静默检查一次更新，不阻塞首屏且发现新版时轻提示 */
      window.setTimeout(() => {
        void checkForUpdates({ force: false, silent: true });
      }, 12000);
    }
  }
}
