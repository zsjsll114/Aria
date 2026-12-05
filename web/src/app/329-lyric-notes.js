/* ============================================================
 * 329-lyric-notes.js — 歌词批注手账（时间戳私人批注 + 播放浮现书签 + Markdown 导出）
 *
 * 入口：
 *   1. 舞台右上角「⋯」菜单 → 「歌词批注手账」
 *   2. 快捷键 Alt+N 快速为当前这一句歌词留下批注
 *   3. Aria.openLyricNotes()
 * ============================================================ */
import { audio } from './20-lyrics-render.js';
import { showToast } from './155-random-toast-match.js';
import { state } from '../infrastructure/state.js';
import { registerAudioListener } from '../core/dualDeck.js';
import { translatePhrase } from '../core/i18n.js';
import { esc } from '../utils/formatters.js';
import {
    addLyricNote,
    deleteLyricNote,
    exportLyricNotesMarkdown,
    findActiveLyricNote,
    getSongLyricNotes,
    loadAllLyricNotes,
    noteTrackKey,
} from '../core/lyricNotes.js';
import { logCatch } from '../services/log.js';

const TAG = 'lyricNotesUI';
const OVERLAY_ID = 'ariaLyricNotesOverlay';
const BOOKMARK_ID = 'ariaLyricNoteBookmark';

/** 情绪标签（零 emoji，使用色点 + 极简排版徽标；同时兼容旧数据 emoji 映射） */
const MOOD_TAGS = [
    { id: '共鸣', color: '#f59e0b' },
    { id: '心动', color: '#f43f5e' },
    { id: '深夜', color: '#6366f1' },
    { id: '高燃', color: '#f97316' },
    { id: '治愈', color: '#14b8a6' },
    { id: '循环', color: '#3b82f6' },
];
const LEGACY_EMOJI_MAP = {
    '\u2728': '共鸣',
    '\u2764\uFE0F': '心动',
    '\u2764': '心动',
    '\uD83C\uDF19': '深夜',
    '\uD83D\uDD25': '高燃',
    '\uD83D\uDCA7': '治愈',
    '\uD83C\uDFA7': '循环',
};

function _resolveMoodMeta(raw) {
    const key = LEGACY_EMOJI_MAP[String(raw || '').trim()] || String(raw || '').trim();
    const hit = MOOD_TAGS.find((m) => m.id === key);
    return hit || MOOD_TAGS[0];
}

let _activeTab = /** @type {'song'|'all'} */ ('song');
let _selectedMood = '共鸣';
let _capturedTime = 0;
let _capturedLyric = '';
let _capturedIndex = -1;
let _lastShownNoteId = '';
let _bookmarkTimer = 0;
/** @type {import('../core/lyricNotes.js').LyricNote[]|null} */
let _notesCache = null;

function _getAllNotesCached() {
    if (_notesCache === null) _notesCache = loadAllLyricNotes();
    return _notesCache;
}

function _invalidateNotesCache() {
    _notesCache = null;
}

function tx(zh) {
    try { return translatePhrase(zh); } catch (e) { logCatch(TAG, e); return zh; }
}

function _fmtSec(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function _lyricStartSec(line) {
    if (!line || typeof line !== 'object') return 0;
    if (Number.isFinite(Number(line.start))) {
        const s = Number(line.start);
        return (line.words || s > 600 || Number.isFinite(Number(line.end))) ? s / 1000 : s;
    }
    const t = Number(line.time || 0);
    return t > 600 ? t / 1000 : t;
}

function _captureCurrentLyric() {
    const nowSec = (audio && Number.isFinite(audio.currentTime)) ? audio.currentTime : 0;
    const list = Array.isArray(state.lyrics) ? state.lyrics : [];
    let bestIdx = -1;
    for (let i = 0; i < list.length; i++) {
        const t = _lyricStartSec(list[i]);
        if (t <= nowSec + 0.15) bestIdx = i;
        else break;
    }
    _capturedIndex = bestIdx;
    const bestLine = bestIdx >= 0 ? list[bestIdx] : null;
    _capturedTime = bestLine ? _lyricStartSec(bestLine) : nowSec;
    _capturedLyric = bestLine ? String(bestLine.original ?? bestLine.text ?? bestLine.lyric ?? '').trim() : '';
}

function _selectLyricByIndex(idx) {
    const list = Array.isArray(state.lyrics) ? state.lyrics : [];
    if (idx < 0 || idx >= list.length) return;
    _capturedIndex = idx;
    const ln = list[idx];
    _capturedTime = _lyricStartSec(ln);
    _capturedLyric = String(ln.original ?? ln.text ?? ln.lyric ?? '').trim();
    _syncCapturePreview();
}

function _showFloatingBookmark(note) {
    if (!note || note.id === _lastShownNoteId) return;
    _lastShownNoteId = note.id;
    let el = document.getElementById(BOOKMARK_ID);
    if (!el) {
        el = document.createElement('div');
        el.id = BOOKMARK_ID;
        el.className = 'aria-lyric-note-bookmark';
        el.addEventListener('click', () => openLyricNotes());
        document.body.appendChild(el);
    }
    const meta = _resolveMoodMeta(note.mood);
    el.innerHTML = `
        <span class="aria-ln-mood-pill"><i class="aria-tag-dot" style="background:${meta.color}"></i>${esc(tx(meta.id))}</span>
        <div class="aria-ln-body">
            <div class="aria-ln-quote">${esc(note.lyricText || _fmtSec(note.timeSec))}</div>
            <div class="aria-ln-text">${esc(note.note)}</div>
        </div>
    `;
    el.classList.add('visible');
    if (_bookmarkTimer) clearTimeout(_bookmarkTimer);
    _bookmarkTimer = window.setTimeout(() => {
        el?.classList.remove('visible');
    }, 4800);
}

function _renderList() {
    const listEl = document.getElementById('ariaLnList');
    if (!listEl) return;
    const csd = globalThis.currentSongData || null;
    const allNotes = _getAllNotesCached();
    const items = _activeTab === 'song' ? getSongLyricNotes(csd, allNotes) : allNotes;
    if (!items.length) {
        listEl.innerHTML = `<div class="aria-feat-empty">${esc(_activeTab === 'song' ? tx('当前歌曲还没有批注，写下此刻的心情吧') : tx('还没有任何歌词批注记录'))}</div>`;
        return;
    }
    listEl.innerHTML = items.map((n) => {
        const meta = _resolveMoodMeta(n.mood);
        return `
        <div class="aria-ln-card" data-ln-id="${esc(n.id)}" style="--ln-accent:${meta.color}">
            <div class="aria-ln-card-head">
                <span class="aria-ln-mood-pill"><i class="aria-tag-dot" style="background:${meta.color}"></i>${esc(tx(meta.id))}</span>
                <button type="button" class="aria-ln-ts-btn" data-ln-jump="${n.timeSec.toFixed(2)}" data-ln-tkey="${esc(n.trackKey)}" data-ln-title="${esc(n.title)}" title="${esc(tx('跳转到此句'))}">${esc(_fmtSec(n.timeSec))}</button>
                <span class="aria-ln-song">${esc(n.title)}${n.artist ? ` · ${esc(n.artist)}` : ''}</span>
                <button type="button" class="aria-ln-del-btn" data-ln-del="${esc(n.id)}" title="${esc(tx('删除'))}" aria-label="${esc(tx('删除'))}">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path></svg>
                </button>
            </div>
            ${n.lyricText ? `<div class="aria-ln-card-quote">${esc(n.lyricText)}</div>` : ''}
            <div class="aria-ln-card-note">${esc(n.note)}</div>
        </div>`;
    }).join('');
}

function _syncCapturePreview() {
    const previewEl = document.getElementById('ariaLnCapturePreview');
    const tsEl = document.getElementById('ariaLnCaptureTs');
    const selectEl = /** @type {HTMLSelectElement|null} */ (document.getElementById('ariaLnLineSelect'));
    if (tsEl) tsEl.textContent = _fmtSec(_capturedTime);
    if (previewEl) {
        previewEl.textContent = _capturedLyric || tx('（当前时刻无歌词文本，将按时间戳记录）');
    }
    if (selectEl) {
        const list = Array.isArray(state.lyrics) ? state.lyrics : [];
        if (list.length > 0) {
            selectEl.style.display = 'block';
            selectEl.innerHTML = list.map((ln, idx) => {
                const txt = String(ln.original ?? ln.text ?? ln.lyric ?? '').trim() || tx('（空白行）');
                const label = `[${_fmtSec(_lyricStartSec(ln))}] ${txt.slice(0, 42)}`;
                return `<option value="${idx}"${idx === _capturedIndex ? ' selected' : ''}>${esc(label)}</option>`;
            }).join('');
        } else {
            selectEl.style.display = 'none';
            selectEl.innerHTML = '';
        }
    }
}

function _ensureOverlay() {
    let el = document.getElementById(OVERLAY_ID);
    if (el) return el;

    el = document.createElement('div');
    el.id = OVERLAY_ID;
    el.className = 'search-overlay aria-feature-overlay';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', tx('歌词批注手账'));
    el.innerHTML = `
        <div class="search-modal aria-feature-modal aria-ln-modal">
            <div class="search-modal-header">
                <div class="aria-feat-head-text">
                    <div class="favorites-title">${esc(tx('歌词批注手账'))}</div>
                    <div class="dw-subtitle">${esc(tx('给戳心的那一句留下批注 · 播放到此句时自动浮现玻璃书签 · 快捷键 Alt+N'))}</div>
                </div>
                <button type="button" class="search-close" id="ariaLnCloseBtn" aria-label="${esc(tx('关闭'))}">
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                </button>
            </div>
            <div class="aria-feature-body">
                <div class="aria-feat-section">
                    <div class="aria-ln-capture-top">
                        <span class="aria-ln-ts-pill" id="ariaLnCaptureTs">00:00</span>
                        <div class="aria-ln-capture-line" id="ariaLnCapturePreview"></div>
                        <div class="aria-ln-step-btns">
                            <button type="button" class="aria-icon-mini-btn" id="ariaLnPrevLineBtn" title="${esc(tx('上一句'))}" aria-label="${esc(tx('上一句'))}">
                                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><polyline points="15 18 9 12 15 6"/></svg>
                            </button>
                            <button type="button" class="aria-icon-mini-btn" id="ariaLnNextLineBtn" title="${esc(tx('下一句'))}" aria-label="${esc(tx('下一句'))}">
                                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><polyline points="9 18 15 12 9 6"/></svg>
                            </button>
                            <button type="button" class="dw-chip-btn" id="ariaLnRefreshCapBtn">${esc(tx('定位当前句'))}</button>
                        </div>
                    </div>
                    <select id="ariaLnLineSelect" class="aria-ln-select" aria-label="${esc(tx('选择歌词行'))}" style="display:none;"></select>
                    <div class="aria-feat-chips" id="ariaLnMoodRow">
                        ${MOOD_TAGS.map((m) => `<button type="button" class="dw-chip-btn aria-mood-chip${m.id === _selectedMood ? ' is-on' : ''}" data-ln-mood="${esc(m.id)}"><i class="aria-tag-dot" style="background:${m.color}"></i><span>${esc(tx(m.id))}</span></button>`).join('')}
                    </div>
                    <textarea id="ariaLnInput" class="aria-feat-textarea" rows="3" maxlength="400" placeholder="${esc(tx('写下这一句歌词让你想起的画面、心情或故事… (Ctrl+Enter 保存)'))}"></textarea>
                    <div class="aria-feat-actions">
                        <button type="button" class="dw-primary-btn" id="ariaLnSaveBtn">${esc(tx('保存批注'))}</button>
                        <button type="button" class="dw-chip-btn" id="ariaLnExportBtn">${esc(tx('导出 Markdown'))}</button>
                    </div>
                </div>
                <div class="aria-ln-tabs-bar">
                    <div class="aria-seg-group">
                        <button type="button" class="aria-seg-btn is-on" data-ln-tab="song">${esc(tx('当前歌曲'))}</button>
                        <button type="button" class="aria-seg-btn" data-ln-tab="all">${esc(tx('全部手账'))}</button>
                    </div>
                </div>
                <div class="aria-ln-list" id="ariaLnList"></div>
            </div>
        </div>
    `;

    el.addEventListener('click', (e) => {
        if (e.target === el) {
            closeLyricNotes();
            return;
        }
        const target = /** @type {HTMLElement|null} */ (e.target);
        const delBtn = target?.closest?.('[data-ln-del]');
        if (delBtn) {
            const id = delBtn.getAttribute('data-ln-del') || '';
            deleteLyricNote(id);
            _invalidateNotesCache();
            _renderList();
            showToast(tx('已删除该条歌词批注'));
            return;
        }
        const jumpBtn = target?.closest?.('[data-ln-jump]');
        if (jumpBtn) {
            const noteKey = jumpBtn.getAttribute('data-ln-tkey') || '';
            const noteTitle = jumpBtn.getAttribute('data-ln-title') || '';
            const curKey = noteTrackKey(globalThis.currentSongData);
            if (noteKey && curKey !== noteKey) {
                showToast(`${tx('该批注属于其他歌曲')}：${noteTitle}`);
                return;
            }
            const sec = Number(jumpBtn.getAttribute('data-ln-jump') || '0');
            if (audio && Number.isFinite(sec)) {
                try {
                    audio.currentTime = sec;
                    if (audio.paused) audio.play().catch((err) => logCatch(TAG, err));
                    showToast(`${tx('已跳转至')} ${_fmtSec(sec)}`);
                } catch (err) { logCatch(TAG, err); }
            }
        }
    });

    el.querySelector('#ariaLnCloseBtn')?.addEventListener('click', closeLyricNotes);
    el.querySelector('#ariaLnRefreshCapBtn')?.addEventListener('click', () => {
        _captureCurrentLyric();
        _syncCapturePreview();
    });
    el.querySelector('#ariaLnPrevLineBtn')?.addEventListener('click', () => {
        const list = Array.isArray(state.lyrics) ? state.lyrics : [];
        if (!list.length) return;
        const nextIdx = _capturedIndex > 0 ? _capturedIndex - 1 : 0;
        _selectLyricByIndex(nextIdx);
    });
    el.querySelector('#ariaLnNextLineBtn')?.addEventListener('click', () => {
        const list = Array.isArray(state.lyrics) ? state.lyrics : [];
        if (!list.length) return;
        const nextIdx = Math.min(list.length - 1, Math.max(0, _capturedIndex + 1));
        _selectLyricByIndex(nextIdx);
    });
    el.querySelector('#ariaLnLineSelect')?.addEventListener('change', (e) => {
        const idx = Number(/** @type {HTMLSelectElement} */ (e.target).value);
        if (Number.isFinite(idx)) _selectLyricByIndex(idx);
    });
    el.querySelectorAll('[data-ln-mood]').forEach((btn) => {
        btn.addEventListener('click', () => {
            _selectedMood = btn.getAttribute('data-ln-mood') || '共鸣';
            el.querySelectorAll('[data-ln-mood]').forEach((b) => {
                b.classList.toggle('is-on', b.getAttribute('data-ln-mood') === _selectedMood);
            });
        });
    });
    el.querySelectorAll('[data-ln-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            _activeTab = btn.getAttribute('data-ln-tab') === 'all' ? 'all' : 'song';
            el.querySelectorAll('[data-ln-tab]').forEach((b) => {
                b.classList.toggle('is-on', b.getAttribute('data-ln-tab') === _activeTab);
            });
            _renderList();
        });
    });
    const doSaveNote = () => {
        const input = /** @type {HTMLTextAreaElement|null} */ (document.getElementById('ariaLnInput'));
        const text = (input?.value || '').trim();
        if (!text) {
            showToast(tx('请先输入批注内容'));
            return;
        }
        const csd = globalThis.currentSongData;
        if (!csd || !(csd.title || csd.song || csd.name || csd.id)) {
            showToast(tx('请先播放一首歌曲再保存批注'));
            return;
        }
        try {
            addLyricNote(csd, {
                timeSec: _capturedTime,
                lyricText: _capturedLyric,
                note: text,
                mood: _selectedMood,
            });
            _invalidateNotesCache();
            if (input) input.value = '';
            _renderList();
            showToast(tx('已记录到歌词批注手账'));
        } catch (err) {
            logCatch(TAG, err);
            showToast(tx('保存批注失败'));
        }
    };
    el.querySelector('#ariaLnSaveBtn')?.addEventListener('click', doSaveNote);
    el.querySelector('#ariaLnInput')?.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            doSaveNote();
        }
    });
    el.querySelector('#ariaLnExportBtn')?.addEventListener('click', () => {
        const notes = _activeTab === 'song'
            ? getSongLyricNotes(globalThis.currentSongData)
            : loadAllLyricNotes();
        const md = exportLyricNotesMarkdown(notes);
        const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'aria-lyric-notes.md';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 3000);
        showToast(tx('已导出 Markdown 歌词手账'));
    });

    document.body.appendChild(el);
    return el;
}

export function openLyricNotes() {
    const el = _ensureOverlay();
    _captureCurrentLyric();
    _syncCapturePreview();
    _renderList();
    el.classList.add('visible');
    setTimeout(() => {
        const ta = document.getElementById('ariaLnInput');
        if (ta) ta.focus();
    }, 60);
}

export function closeLyricNotes() {
    const el = document.getElementById(OVERLAY_ID);
    if (el) el.classList.remove('visible');
}

/* 播放到带批注的歌词时间点时浮现玻璃书签（读内存缓存，避免 timeupdate 反复 JSON.parse） */
registerAudioListener('timeupdate', () => {
    if (!audio || audio.paused) return;
    const csd = globalThis.currentSongData;
    if (!csd) return;
    const allNotes = _getAllNotesCached();
    if (!allNotes.length) return;
    const notes = getSongLyricNotes(csd, allNotes);
    if (!notes.length) return;
    const hit = findActiveLyricNote(notes, audio.currentTime, 3.8);
    if (hit) _showFloatingBookmark(hit);
});

registerAudioListener('emptied', () => {
    _lastShownNoteId = '';
    document.getElementById(BOOKMARK_ID)?.classList.remove('visible');
});

document.addEventListener('keydown', (e) => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'n' || e.key === 'N')) {
        e.preventDefault();
        openLyricNotes();
    } else if (e.key === 'Escape') {
        const el = document.getElementById(OVERLAY_ID);
        if (el && el.classList.contains('visible')) {
            e.stopPropagation();
            closeLyricNotes();
        }
    }
});

if (typeof window !== 'undefined' && window.Aria) {
    window.Aria.openLyricNotes = openLyricNotes;
    window.Aria.closeLyricNotes = closeLyricNotes;
}
