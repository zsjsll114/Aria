/* ============================================================
 * 330-listen-together.js — 一起听 · 共振空间（房主/听友同步 + 歌词实时弹幕与表情印章）
 *
 * 后端路由：room_bus.py (/api/room/create|join|state|sync|react|leave)
 * 支持局域网多设备（启动本地服务器-局域网.bat）或本机多窗口实时共振听歌。
 * ============================================================ */
import { audio } from './20-lyrics-render.js';
import { loadPlaylistTrack } from './135-crossfade.js';
import { showToast } from './155-random-toast-match.js';
import { state } from '../infrastructure/state.js';
import { translatePhrase } from '../core/i18n.js';
import { esc } from '../utils/formatters.js';
import { logCatch, logWarn } from '../services/log.js';

const TAG = 'listenTogether';
const OVERLAY_ID = 'ariaRoomOverlay';
const STAGE_FX_ID = 'ariaRoomStageOverlay';
const NICK_KEY = 'aria_room_nick_v1';

/** 共振印章（零 emoji，极简色点 + 排版标签；兼容旧端发来的 emoji 反应） */
const RESONANCE_STAMPS = [
    { id: '心动', color: '#f43f5e' },
    { id: '高燃', color: '#f97316' },
    { id: '破防', color: '#38bdf8' },
    { id: '神仙旋律', color: '#a855f7' },
    { id: '单曲循环', color: '#10b981' },
];
const LEGACY_REACTION_MAP = {
    '\u2764\uFE0F': '心动',
    '\u2764': '心动',
    '\uD83D\uDD25': '高燃',
    '\uD83D\uDE2D': '破防',
    '\u2728': '神仙旋律',
    '\uD83D\uDC4F': '单曲循环',
    '\uD83D\uDCAC': '',
};

function _stampColor(label) {
    const hit = RESONANCE_STAMPS.find((s) => s.id === label);
    return hit ? hit.color : 'var(--aria-accent, #fa2d48)';
}

let _roomCode = '';
let _clientId = '';
let _role = /** @type {'host'|'guest'|''} */ ('');
let _latestSeq = 0;
let _pollTimer = 0;
let _autoFollowTrack = true;
let _lastFollowedTrackSig = '';
/** @type {Array<{ id: string, name: string, isHost: boolean }>} */
let _members = [];
/** @type {any} */
let _remotePlayback = null;

function tx(zh) {
    try { return translatePhrase(zh); } catch (e) { logCatch(TAG, e); return zh; }
}

function _getSavedNick() {
    try { return localStorage.getItem(NICK_KEY) || ''; } catch { return ''; }
}

function _saveNick(name) {
    try { localStorage.setItem(NICK_KEY, name); } catch { /* ignore */ }
}

function _buildCurrentPlaybackPayload() {
    const csd = globalThis.currentSongData || {};
    return {
        title: String(csd.title || csd.song || csd.name || '').trim(),
        artist: String(csd.artist || csd.singer || '').trim(),
        cover: String(csd.cover || '').trim(),
        source: String(csd.source || '').trim(),
        trackId: String(csd.id || csd.mid || '').trim(),
        mid: String(csd.mid || '').trim(),
        hash: String(csd.hash || csd.fileHash || '').trim(),
        positionSec: (audio && Number.isFinite(audio.currentTime)) ? audio.currentTime : 0,
        durationSec: (audio && Number.isFinite(audio.duration)) ? audio.duration : 0,
        isPlaying: Boolean(audio && !audio.paused),
    };
}

function _followHostTrack(pb, force = false) {
    if (!pb || !pb.title) return false;
    const sig = `${pb.source || ''}|${pb.trackId || pb.mid || pb.hash || ''}|${pb.title}`;
    if (!force && sig === _lastFollowedTrackSig) return false;
    if (!pb.source || !(pb.trackId || pb.mid || pb.hash)) {
        if (force) showToast(tx('房主当前播放的是本地文件，无法跨设备拉取音源'));
        return false;
    }
    _lastFollowedTrackSig = sig;
    try {
        if (!Array.isArray(state.playlist)) state.playlist = [];
        const pl = state.playlist;
        const trackObj = {
            title: pb.title,
            artist: pb.artist || '',
            cover: pb.cover || '',
            source: pb.source,
            id: pb.trackId || pb.mid || pb.hash,
            mid: pb.mid || pb.trackId || '',
            hash: pb.hash || '',
        };
        let idx = pl.findIndex((t) => t && t.source === trackObj.source && String(t.id || t.mid || '') === String(trackObj.id));
        if (idx < 0) {
            pl.push(trackObj);
            idx = pl.length - 1;
        }
        loadPlaylistTrack(idx);
        showToast(`${tx('正在跟随房主播放')}：${pb.title}`);
        return true;
    } catch (e) {
        logCatch(TAG, e);
        return false;
    }
}

function _ensureStageFxLayer() {
    let layer = document.getElementById(STAGE_FX_ID);
    if (!layer) {
        layer = document.createElement('div');
        layer.id = STAGE_FX_ID;
        layer.className = 'aria-room-stage-fx';
        document.body.appendChild(layer);
    }
    return layer;
}

function _spawnFloatingReaction(item) {
    if (!item) return;
    const layer = _ensureStageFxLayer();
    const pill = document.createElement('div');
    pill.className = 'aria-room-fx-pill';
    const topPct = 18 + Math.random() * 54;
    pill.style.top = `${topPct.toFixed(1)}%`;
    const rawStamp = String(item.emoji || '').trim();
    const cleanStamp = Object.prototype.hasOwnProperty.call(LEGACY_REACTION_MAP, rawStamp)
        ? LEGACY_REACTION_MAP[rawStamp]
        : rawStamp;
    const bodyText = [cleanStamp ? tx(cleanStamp) : '', String(item.text || '').trim()].filter(Boolean).join(' · ');
    const dotColor = _stampColor(cleanStamp);
    pill.innerHTML = `<i class="aria-tag-dot" style="background:${dotColor}"></i><span class="aria-room-fx-sender">${esc(item.sender || '')}</span><span class="aria-room-fx-msg">${esc(bodyText)}</span>`;
    layer.appendChild(pill);
    setTimeout(() => {
        pill.remove();
    }, 4800);
}

async function _postRoom(path, body) {
    const resp = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
    });
    return resp.json();
}

function _stopPolling() {
    if (_pollTimer) {
        clearInterval(_pollTimer);
        _pollTimer = 0;
    }
}

function _applyGuestPlaybackSync(pb, serverTimeMs) {
    if (!pb || !pb.title) return;
    const csd = globalThis.currentSongData || {};
    const curTitle = String(csd.title || csd.song || csd.name || '').trim();
    const sameTrack = curTitle && pb.title && curTitle.toLowerCase() === pb.title.toLowerCase();
    if (!sameTrack) {
        if (_autoFollowTrack) _followHostTrack(pb, false);
        return;
    }
    if (!audio) return;

    const elapsedSec = pb.isPlaying
        ? Math.max(0, (Number(serverTimeMs) - Number(pb.updatedAtMs || serverTimeMs)) / 1000)
        : 0;
    const targetSec = Math.max(0, Number(pb.positionSec || 0) + elapsedSec);
    if (Number.isFinite(audio.duration) && audio.duration > 0 && targetSec < audio.duration) {
        const drift = Math.abs((audio.currentTime || 0) - targetSec);
        if (drift > 1.8) {
            try { audio.currentTime = targetSec; } catch (e) { logCatch(TAG, e); }
        }
    }
    if (pb.isPlaying && audio.paused) {
        audio.play().catch((e) => logCatch(TAG, e));
    } else if (!pb.isPlaying && !audio.paused) {
        audio.pause();
    }
}

async function _tickSync() {
    if (!_roomCode || !_clientId) return;
    try {
        if (_role === 'host') {
            await _postRoom('/api/room/sync', {
                code: _roomCode,
                clientId: _clientId,
                playback: _buildCurrentPlaybackPayload(),
            });
        }
        const url = `/api/room/state?code=${encodeURIComponent(_roomCode)}&clientId=${encodeURIComponent(_clientId)}&sinceSeq=${_latestSeq}`;
        const resp = await fetch(url);
        const data = await resp.json();
        if (!data || !data.ok) {
            _stopPolling();
            _roomCode = '';
            _clientId = '';
            _role = '';
            _renderRoomUi();
            showToast(tx('共振房间已关闭'));
            return;
        }
        _role = data.role === 'host' ? 'host' : 'guest';
        _members = Array.isArray(data.members) ? data.members : [];
        _remotePlayback = data.playback || null;
        if (Array.isArray(data.reactions)) {
            for (const r of data.reactions) {
                if (r && r.seq > _latestSeq) {
                    _latestSeq = r.seq;
                    _spawnFloatingReaction(r);
                }
            }
        }
        if (Number(data.latestSeq) > _latestSeq) {
            _latestSeq = Number(data.latestSeq);
        }
        if (_role === 'guest') {
            _applyGuestPlaybackSync(_remotePlayback, data.serverTimeMs);
        }
        _patchRoomLiveState();
    } catch (e) {
        logWarn(TAG, '房间同步心跳失败:', e);
    }
}

let _renderedMode = '';

function _patchRoomLiveState() {
    const mode = _roomCode ? `in:${_role}` : 'out';
    if (mode !== _renderedMode) {
        _renderRoomUi();
        return;
    }
    if (!_roomCode) return;
    const trackEl = document.getElementById('ariaRoomNowTrack');
    const membersEl = document.getElementById('ariaRoomMembers');
    const roleEl = document.getElementById('ariaRoomRoleText');
    if (roleEl) {
        roleEl.textContent = _role === 'host'
            ? tx('你是房主 · 正在实时广播进度')
            : tx('听友模式 · 自动对齐房主进度');
    }
    if (trackEl) {
        trackEl.textContent = (_remotePlayback && _remotePlayback.title)
            ? `${_remotePlayback.title}${_remotePlayback.artist ? ` - ${_remotePlayback.artist}` : ''}`
            : tx('等待房主点歌…');
    }
    if (membersEl) {
        membersEl.innerHTML = _members.map((m) => `
            <span class="aria-room-member${m.isHost ? ' is-host' : ''}">${esc(m.name)}${m.isHost ? ` · ${esc(tx('房主'))}` : ''}</span>
        `).join('');
    }
}

function _startPolling() {
    _stopPolling();
    _pollTimer = window.setInterval(() => { void _tickSync(); }, 1300);
}

async function _createRoom() {
    const nickEl = /** @type {HTMLInputElement|null} */ (document.getElementById('ariaRoomNick'));
    const nick = (nickEl?.value || '').trim() || '房主';
    _saveNick(nick);
    try {
        const res = await _postRoom('/api/room/create', {
            name: nick,
            playback: _buildCurrentPlaybackPayload(),
        });
        if (!res || !res.ok) {
            showToast(tx('创建共振房间失败'));
            return;
        }
        _roomCode = res.code;
        _clientId = res.clientId;
        _role = 'host';
        _latestSeq = Number(res.latestSeq || 0);
        _members = Array.isArray(res.members) ? res.members : [];
        _remotePlayback = res.playback || null;
        _startPolling();
        _renderRoomUi();
        showToast(`${tx('已创建共振房间')} ${_roomCode}`);
    } catch (e) {
        logWarn(TAG, 'createRoom error:', e);
        showToast(tx('创建共振房间失败，请检查本地服务'));
    }
}

async function _joinRoom(codeOverride) {
    const nickEl = /** @type {HTMLInputElement|null} */ (document.getElementById('ariaRoomNick'));
    const codeEl = /** @type {HTMLInputElement|null} */ (document.getElementById('ariaRoomCodeInput'));
    const nick = (nickEl?.value || '').trim() || _getSavedNick() || '听友';
    const code = String(codeOverride || codeEl?.value || '').trim().toUpperCase();
    if (!code) {
        showToast(tx('请输入 6 位房间码'));
        return;
    }
    _saveNick(nick);
    try {
        const res = await _postRoom('/api/room/join', { code, name: nick, clientId: _clientId });
        if (!res || !res.ok) {
            showToast((res && res.error) || tx('加入房间失败'));
            return;
        }
        _roomCode = res.code;
        _clientId = res.clientId;
        _role = res.role === 'host' ? 'host' : 'guest';
        _latestSeq = Number(res.latestSeq || 0);
        _members = Array.isArray(res.members) ? res.members : [];
        _remotePlayback = res.playback || null;
        _startPolling();
        _renderRoomUi();
        showToast(`${tx('已加入共振房间')} ${_roomCode}`);
    } catch (e) {
        logWarn(TAG, 'joinRoom error:', e);
        showToast(tx('加入房间失败'));
    }
}

async function _leaveRoom() {
    const oldCode = _roomCode;
    const oldCid = _clientId;
    _stopPolling();
    _roomCode = '';
    _clientId = '';
    _role = '';
    _members = [];
    _remotePlayback = null;
    _renderRoomUi();
    if (oldCode && oldCid) {
        try {
            await _postRoom('/api/room/leave', { code: oldCode, clientId: oldCid });
        } catch (e) { logCatch(TAG, e); }
    }
    showToast(tx('已离开共振房间'));
}

async function _sendReaction(emoji, text) {
    if (!_roomCode || !_clientId) return;
    try {
        const res = await _postRoom('/api/room/react', {
            code: _roomCode,
            clientId: _clientId,
            emoji: emoji || '',
            text: text || '',
            lyricTime: (audio && Number.isFinite(audio.currentTime)) ? audio.currentTime : 0,
        });
        if (res && res.ok && res.item) {
            if (res.item.seq > _latestSeq) _latestSeq = res.item.seq;
            _spawnFloatingReaction(res.item);
        }
    } catch (e) { logCatch(TAG, e); }
}

function _renderRoomUi() {
    const body = document.getElementById('ariaRoomBody');
    if (!body) return;
    _renderedMode = _roomCode ? `in:${_role}` : 'out';
    if (!_roomCode) {
        body.innerHTML = `
            <div class="aria-feat-section">
                <label class="aria-feat-field">
                    <span>${esc(tx('你的昵称'))}</span>
                    <input type="text" id="ariaRoomNick" maxlength="24" value="${esc(_getSavedNick() || 'Aria 听友')}" placeholder="${esc(tx('输入房间昵称'))}">
                </label>
            </div>
            <div class="aria-room-lobby-grid">
                <div class="aria-room-card">
                    <div class="aria-room-card-title">${esc(tx('发起共振'))}</div>
                    <div class="aria-room-card-desc">${esc(tx('作为房主广播当前曲目与进度，邀请好友实时同步听歌'))}</div>
                    <button type="button" class="dw-primary-btn" id="ariaRoomCreateBtn">${esc(tx('创建共振房间'))}</button>
                </div>
                <div class="aria-room-card">
                    <div class="aria-room-card-title">${esc(tx('加入房间'))}</div>
                    <div class="aria-room-card-desc">${esc(tx('输入好友分享的 6 位房间码，自动对齐播放与进度'))}</div>
                    <div class="aria-room-join-row">
                        <input type="text" id="ariaRoomCodeInput" class="aria-room-code-input" maxlength="8" placeholder="${esc(tx('6 位房间码'))}">
                        <button type="button" class="dw-chip-btn" id="ariaRoomJoinBtn">${esc(tx('加入'))}</button>
                    </div>
                </div>
            </div>
            <div class="aria-feat-hint">${esc(tx('同一局域网（启动局域网模式）或本机多窗口皆可同步听歌，并在歌词画面实时发送共鸣印章与弹幕。'))}</div>
        `;
        body.querySelector('#ariaRoomCreateBtn')?.addEventListener('click', () => { void _createRoom(); });
        body.querySelector('#ariaRoomJoinBtn')?.addEventListener('click', () => { void _joinRoom(); });
        const codeInput = /** @type {HTMLInputElement|null} */ (body.querySelector('#ariaRoomCodeInput'));
        codeInput?.addEventListener('input', () => {
            codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
        });
        codeInput?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') void _joinRoom();
        });
        return;
    }

    const memberHtml = _members.map((m) => `
        <span class="aria-room-member${m.isHost ? ' is-host' : ''}">${esc(m.name)}${m.isHost ? ` · ${esc(tx('房主'))}` : ''}</span>
    `).join('');
    const nowTitle = (_remotePlayback && _remotePlayback.title)
        ? `${_remotePlayback.title}${_remotePlayback.artist ? ` - ${_remotePlayback.artist}` : ''}`
        : tx('等待房主点歌…');

    body.innerHTML = `
        <div class="aria-room-banner">
            <div>
                <div class="aria-room-code-label">${esc(tx('共振房间码'))}</div>
                <div class="aria-room-code">${esc(_roomCode)}</div>
            </div>
            <div class="aria-room-banner-btns">
                <button type="button" class="dw-chip-btn" id="ariaRoomCopyCodeBtn">${esc(tx('复制房间码'))}</button>
                <button type="button" class="dw-chip-btn" id="ariaRoomCopyLinkBtn">${esc(tx('复制邀请链接'))}</button>
                <button type="button" class="dw-chip-btn dw-chip-warn" id="ariaRoomLeaveBtn">${esc(tx('离开房间'))}</button>
            </div>
        </div>
        <div class="aria-feat-section">
            <div class="aria-room-now">
                <span class="aria-room-role" id="ariaRoomRoleText"><i class="aria-live-dot"></i>${esc(_role === 'host' ? tx('你是房主 · 正在实时广播进度') : tx('听友模式 · 自动对齐房主进度'))}</span>
                <div class="aria-room-track" id="ariaRoomNowTrack">${esc(nowTitle)}</div>
                ${_role === 'guest' ? `
                <div class="aria-feat-chips" style="margin-top:6px;">
                    <label class="dw-autostart"><input type="checkbox" id="ariaRoomAutoFollow"${_autoFollowTrack ? ' checked' : ''}><span>${esc(tx('自动跟随房主切歌'))}</span></label>
                    <button type="button" class="dw-chip-btn" id="ariaRoomSyncTrackBtn">${esc(tx('立即同步播此曲'))}</button>
                </div>` : ''}
            </div>
            <div class="aria-room-members" id="ariaRoomMembers">${memberHtml}</div>
        </div>
        <div class="aria-feat-section">
            <div class="aria-feat-sec-head">
                <span class="aria-feat-sec-title">${esc(tx('实时共鸣'))}</span>
            </div>
            <div class="aria-feat-chips">
                ${RESONANCE_STAMPS.map((st) => `<button type="button" class="dw-chip-btn aria-mood-chip" data-room-stamp="${esc(st.id)}"><i class="aria-tag-dot" style="background:${st.color}"></i><span>${esc(tx(st.id))}</span></button>`).join('')}
            </div>
            <div class="aria-room-join-row">
                <input type="text" id="ariaRoomDanmakuInput" maxlength="60" placeholder="${esc(tx('发一条漂浮歌词弹幕，与房间里的伙伴共鸣…'))}">
                <button type="button" class="dw-primary-btn" id="ariaRoomSendBtn">${esc(tx('发送'))}</button>
            </div>
        </div>
    `;

    body.querySelector('#ariaRoomCopyCodeBtn')?.addEventListener('click', () => {
        navigator.clipboard?.writeText(_roomCode).catch((e) => logCatch(TAG, e));
        showToast(`${tx('已复制房间码')} ${_roomCode}`);
    });
    body.querySelector('#ariaRoomCopyLinkBtn')?.addEventListener('click', async () => {
        const u = new URL(window.location.href);
        u.searchParams.set('room', _roomCode);
        if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') {
            try {
                const info = await fetch('/api/remote/info').then((r) => (r.ok ? r.json() : null));
                const lanUrl = info && (info.lanUrl || info.url);
                if (lanUrl && /^https?:\/\//i.test(lanUrl)) {
                    const lu = new URL(lanUrl);
                    u.hostname = lu.hostname;
                    if (lu.port) u.port = lu.port;
                }
            } catch (e) { logCatch(TAG, e); }
        }
        navigator.clipboard?.writeText(u.toString()).catch((e) => logCatch(TAG, e));
        showToast(tx('已复制邀请链接（打开即自动加入）'));
    });
    body.querySelector('#ariaRoomAutoFollow')?.addEventListener('change', (e) => {
        _autoFollowTrack = Boolean(e.target && e.target.checked);
    });
    body.querySelector('#ariaRoomSyncTrackBtn')?.addEventListener('click', () => {
        if (_remotePlayback) _followHostTrack(_remotePlayback, true);
    });
    body.querySelector('#ariaRoomLeaveBtn')?.addEventListener('click', () => { void _leaveRoom(); });
    body.querySelectorAll('[data-room-stamp]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const stamp = btn.getAttribute('data-room-stamp') || '心动';
            void _sendReaction(stamp, '');
        });
    });
    const sendDanmaku = () => {
        const inp = /** @type {HTMLInputElement|null} */ (document.getElementById('ariaRoomDanmakuInput'));
        const txt = (inp?.value || '').trim();
        if (!txt) return;
        if (inp) inp.value = '';
        void _sendReaction('', txt);
    };
    body.querySelector('#ariaRoomSendBtn')?.addEventListener('click', sendDanmaku);
    body.querySelector('#ariaRoomDanmakuInput')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') sendDanmaku();
    });
}

function _ensureOverlay() {
    let el = document.getElementById(OVERLAY_ID);
    if (el) return el;

    el = document.createElement('div');
    el.id = OVERLAY_ID;
    el.className = 'search-overlay aria-feature-overlay';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', tx('一起听 · 共振空间'));
    el.innerHTML = `
        <div class="search-modal aria-feature-modal">
            <div class="search-modal-header">
                <div class="aria-feat-head-text">
                    <div class="favorites-title">${esc(tx('一起听 · 共振空间'))}</div>
                    <div class="dw-subtitle">${esc(tx('局域网/多端毫秒级进度同步 · 实时漂浮歌词弹幕与共鸣印章'))}</div>
                </div>
                <button type="button" class="search-close" id="ariaRoomCloseBtn" aria-label="${esc(tx('关闭'))}">
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                </button>
            </div>
            <div class="aria-feature-body" id="ariaRoomBody"></div>
        </div>
    `;
    el.addEventListener('click', (e) => {
        if (e.target === el) closeListenTogether();
    });
    el.querySelector('#ariaRoomCloseBtn')?.addEventListener('click', closeListenTogether);
    document.body.appendChild(el);
    return el;
}

export function openListenTogether() {
    const el = _ensureOverlay();
    _renderRoomUi();
    el.classList.add('visible');
}

export function closeListenTogether() {
    const el = document.getElementById(OVERLAY_ID);
    if (el) el.classList.remove('visible');
}

export function isInListenTogetherRoom() {
    return Boolean(_roomCode);
}

/* URL 携带 ?room=XXXXXX 时自动加入房间 */
try {
    const initRoom = new URLSearchParams(window.location.search).get('room');
    if (initRoom && /^[A-Za-z0-9]{6,8}$/.test(initRoom.trim())) {
        setTimeout(() => { void _joinRoom(initRoom.trim().toUpperCase()); }, 1500);
    }
} catch (e) { logCatch(TAG, e); }

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        const el = document.getElementById(OVERLAY_ID);
        if (el && el.classList.contains('visible')) {
            e.stopPropagation();
            closeListenTogether();
        }
    }
});

if (typeof window !== 'undefined' && window.Aria) {
    window.Aria.openListenTogether = openListenTogether;
    window.Aria.closeListenTogether = closeListenTogether;
    window.Aria.isInListenTogetherRoom = isInListenTogetherRoom;
}
