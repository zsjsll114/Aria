/* ============================================================
 * core/playback/commands.js — Aria 4.0 统一播放与面板命令总线
 *
 * 消除工作区底栏、舞台按钮、快捷键、右侧控制面板之间的 `.click()` 模拟耦合：
 * 所有播控、队列、右侧控制面板与视觉工坊命令收敛到唯一入口 `Aria.commands`。
 * 依赖在运行时由业务模块注册，避免引入分片间静态循环引用。
 * ============================================================ */
import { logCatch } from '../../services/log.js';

const TAG = 'commands';

/** @type {Record<string, any>} */
const _handlers = {
    togglePlay: null,
    nextTrack: null,
    prevTrack: null,
    seekSeconds: null,
    setVolume: null,
    toggleFavorite: null,
    playTrackAt: null,
    playNext: null,
    appendTrack: null,
    removeQueueAt: null,
    clearQueue: null,
    openPanel: null,
    togglePanel: null,
    closePanel: null,
    panelState: null,
    openStudio: null,
    openHome: null,
    navigate: null,
};

/** @type {Set<(ev: { type: string, payload?: any }) => void>} */
const _listeners = new Set();

function emit(type, payload) {
    _listeners.forEach((fn) => {
        try { fn({ type, payload }); } catch (e) { logCatch(TAG, e); }
    });
}

/**
 * 业务模块注册底层真实处理器（如 65/70/95/245/335/315）
 * @param {Partial<typeof _handlers>} patch
 */
export function registerCommandHandlers(patch) {
    if (!patch || typeof patch !== 'object') return;
    for (const [k, fn] of Object.entries(patch)) {
        if (k in _handlers && typeof fn === 'function') {
            _handlers[k] = fn;
        }
    }
}

export function onCommandEvent(fn) {
    if (typeof fn !== 'function') return () => {};
    _listeners.add(fn);
    return () => _listeners.delete(fn);
}

function getAriaNs() {
    return (typeof globalThis !== 'undefined' && globalThis.Aria) ? globalThis.Aria : null;
}

export const commands = {
    playback: {
        toggle() {
            try {
                if (_handlers.togglePlay) return _handlers.togglePlay();
                if (typeof document !== 'undefined') document.getElementById('playBtn')?.click();
            } catch (e) { logCatch(TAG, e); }
        },
        next() {
            try {
                if (_handlers.nextTrack) return _handlers.nextTrack();
                if (typeof document !== 'undefined') document.getElementById('nextBtn')?.click();
            } catch (e) { logCatch(TAG, e); }
        },
        previous() {
            try {
                if (_handlers.prevTrack) return _handlers.prevTrack();
                if (typeof document !== 'undefined') document.getElementById('prevBtn')?.click();
            } catch (e) { logCatch(TAG, e); }
        },
        seek(seconds) {
            const sec = Number(seconds);
            if (!Number.isFinite(sec) || sec < 0) return;
            try {
                if (_handlers.seekSeconds) return _handlers.seekSeconds(sec);
            } catch (e) { logCatch(TAG, e); }
        },
        setVolume(percent) {
            const pct = Math.max(0, Math.min(100, Number(percent) || 0));
            try {
                if (_handlers.setVolume) return _handlers.setVolume(pct);
            } catch (e) { logCatch(TAG, e); }
        },
        toggleFavorite() {
            try {
                if (_handlers.toggleFavorite) return _handlers.toggleFavorite();
                if (typeof document !== 'undefined') document.getElementById('favoriteBtn')?.click();
            } catch (e) { logCatch(TAG, e); }
        },
        setMode(mode, opts = {}) {
            const m = String(mode || '').trim();
            if (!m) return;
            try {
                const ns = getAriaNs();
                if (ns && typeof ns.switchViewMode === 'function') {
                    ns.switchViewMode(m, opts);
                    emit('mode:changed', { mode: m });
                }
            } catch (e) { logCatch(TAG, e); }
        },
    },

    queue: {
        getTracks() {
            const pl = (typeof globalThis !== 'undefined' && Array.isArray(globalThis.playlist)) ? globalThis.playlist : [];
            return pl;
        },
        currentIndex() {
            return (typeof globalThis !== 'undefined' && typeof globalThis.currentTrackIndex === 'number')
                ? globalThis.currentTrackIndex
                : -1;
        },
        playIndex(idx) {
            try {
                if (_handlers.playTrackAt) return _handlers.playTrackAt(idx);
            } catch (e) { logCatch(TAG, e); }
        },
        playNext(track, source) {
            try {
                if (_handlers.playNext) return _handlers.playNext(track, source);
                const ns = getAriaNs();
                if (ns && typeof ns.enqueuePlayNextTrack === 'function') {
                    return ns.enqueuePlayNextTrack(track, source);
                }
            } catch (e) { logCatch(TAG, e); }
            return null;
        },
        append(track, source) {
            try {
                if (_handlers.appendTrack) return _handlers.appendTrack(track, source);
            } catch (e) { logCatch(TAG, e); }
            return null;
        },
        removeAt(idx) {
            try {
                if (_handlers.removeQueueAt) return _handlers.removeQueueAt(idx);
            } catch (e) { logCatch(TAG, e); }
        },
        clear() {
            try {
                if (_handlers.clearQueue) return _handlers.clearQueue();
            } catch (e) { logCatch(TAG, e); }
        },
    },

    panels: {
        open(tab = 'style') {
            try {
                if (_handlers.openPanel) {
                    _handlers.openPanel(tab);
                    emit('panel:open', { tab });
                    return true;
                }
            } catch (e) { logCatch(TAG, e); }
            return false;
        },
        toggle(tab = 'style') {
            try {
                if (_handlers.togglePanel) {
                    const open = _handlers.togglePanel(tab);
                    emit(open ? 'panel:open' : 'panel:close', { tab });
                    return open;
                }
                if (tab === 'queue' && typeof document !== 'undefined') {
                    document.getElementById('playlistManagerToggle')?.click();
                }
            } catch (e) { logCatch(TAG, e); }
            return false;
        },
        close() {
            try {
                if (_handlers.closePanel) {
                    _handlers.closePanel();
                    emit('panel:close', {});
                }
            } catch (e) { logCatch(TAG, e); }
        },
        state() {
            try {
                if (_handlers.panelState) return _handlers.panelState();
            } catch (e) { logCatch(TAG, e); }
            return { open: false, tab: 'style', pinned: false };
        },
    },

    nav: {
        go(route, opts = {}) {
            try {
                if (_handlers.navigate) return _handlers.navigate(route, opts);
                const ns = getAriaNs();
                if (ns && ns.workspace && typeof ns.workspace.navigate === 'function') {
                    return ns.workspace.navigate(route, opts);
                }
            } catch (e) { logCatch(TAG, e); }
            return null;
        },
        openStudio(mode) {
            try {
                if (_handlers.openStudio) return _handlers.openStudio(mode);
                return commands.nav.go('studio', mode ? { subTitle: String(mode) } : {});
            } catch (e) { logCatch(TAG, e); }
            return null;
        },
        openHome() {
            try {
                if (_handlers.openHome) return _handlers.openHome();
                return commands.nav.go('home');
            } catch (e) { logCatch(TAG, e); }
            return null;
        },
    },
};

export default commands;
