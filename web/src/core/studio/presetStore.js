/* ============================================================
 * core/studio/presetStore.js — Aria 4.0 视觉预设、作用域绑定与断点续播存储
 *
 * 零 DOM 依赖、纯逻辑可单测：
 *  1. 视觉预设（Visual Preset）：同时打包 视觉模式 + 模式参数 + 字体/字重 + 封面背景律动
 *  2. 作用域绑定优先级（由高到低）：
 *       临时手动切换 (temporary) → 单曲 (track) → 歌单 (playlist) → 歌手 (artist) → 全局 (global)
 *  3. 最近使用的视觉模式列表（供视觉工坊与首页快速直达）
 *  4. 断点续播快照（供首页「上次听到这里」一键恢复歌曲与进度）
 * ============================================================ */

export const PRESETS_STORAGE_KEY = 'aria_studio_presets_v1';
export const BINDINGS_STORAGE_KEY = 'aria_studio_bindings_v1';
export const RECENT_MODES_STORAGE_KEY = 'aria_recent_modes_v1';
export const RESUME_SESSION_STORAGE_KEY = 'aria_resume_session_v1';

/** @typedef {'global'|'artist'|'playlist'|'track'} PresetScopeType */

/**
 * @typedef {{
 *   id: string,
 *   name: string,
 *   mode: string,
 *   modeParams: Record<string, any>,
 *   fontFamily?: string,
 *   fontWeight?: number,
 *   bgAudioPulse?: boolean,
 *   bgAudioPulseStrength?: number,
 *   createdAt: number,
 *   updatedAt: number,
 * }} VisualPreset
 */

/**
 * @typedef {{
 *   scopeKey: string,
 *   scopeType: PresetScopeType,
 *   scopeLabel: string,
 *   presetId: string,
 *   updatedAt: number,
 * }} ScopeBinding
 */

function defaultStorage() {
    try {
        if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
            return globalThis.localStorage;
        }
    } catch { /* 隐私模式忽略 */ }
    return null;
}

function readJson(storage, key, fallback) {
    if (!storage) return fallback;
    try {
        const raw = storage.getItem(key);
        if (!raw) return fallback;
        const parsed = JSON.parse(raw);
        return parsed !== null && parsed !== undefined ? parsed : fallback;
    } catch {
        return fallback;
    }
}

function writeJson(storage, key, value) {
    if (!storage) return false;
    try {
        storage.setItem(key, JSON.stringify(value));
        return true;
    } catch {
        return false;
    }
}

export function normalizeScopeToken(raw) {
    return String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function makeTrackScopeKey(song) {
    if (!song) return '';
    if (typeof song === 'string') {
        const s = normalizeScopeToken(song);
        return s ? `track:${s}` : '';
    }
    const src = normalizeScopeToken(song.source || '');
    const id = normalizeScopeToken(song.mid || song.id || '');
    if (src && id) return `track:${src}:${id}`;
    const title = normalizeScopeToken(song.title || song.song || '');
    const artist = normalizeScopeToken(song.artist || song.singer || '');
    if (title) return `track:${title}|${artist}`;
    return '';
}

export function makeArtistScopeKey(artistName) {
    const primary = String(artistName || '').split(/\s*[/、,&]\s*/)[0];
    const norm = normalizeScopeToken(primary);
    return norm ? `artist:${norm}` : '';
}

export function makePlaylistScopeKey(playlistId) {
    const norm = normalizeScopeToken(playlistId);
    return norm ? `playlist:${norm}` : '';
}

export function makeGlobalScopeKey() {
    return 'global';
}

/**
 * 创建预设与作用域仓库（支持注入内存 storage 做无 DOM 单元测试）
 * @param {Storage | { getItem: (k:string)=>string|null, setItem: (k:string,v:string)=>void }} [storageOverride]
 */
export function createPresetStore(storageOverride) {
    const st = storageOverride || defaultStorage();
    /** 临时覆盖：仅对当前这首歌有效，切歌即清 */
    let _tempTrackKey = '';
    let _tempActive = false;

    /** @returns {VisualPreset[]} */
    function listPresets() {
        const arr = readJson(st, PRESETS_STORAGE_KEY, []);
        return Array.isArray(arr) ? arr.filter((x) => x && x.id && x.mode) : [];
    }

    /** @param {string} id @returns {VisualPreset|null} */
    function getPreset(id) {
        return listPresets().find((p) => p.id === id) || null;
    }

    /**
     * 新建或更新预设
     * @param {Partial<VisualPreset> & { mode: string, name?: string }} input
     * @returns {VisualPreset}
     */
    function savePreset(input) {
        const now = Date.now();
        const all = listPresets();
        const mode = String(input.mode || 'cover').trim() || 'cover';
        const id = String(input.id || `preset_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`);
        const existingIdx = all.findIndex((p) => p.id === id);
        /** @type {VisualPreset} */
        const record = {
            id,
            name: String(input.name || `${mode} 预设`).trim() || `${mode} 预设`,
            mode,
            modeParams: (input.modeParams && typeof input.modeParams === 'object') ? { ...input.modeParams } : {},
            fontFamily: typeof input.fontFamily === 'string' ? input.fontFamily : 'default',
            fontWeight: Number.isFinite(Number(input.fontWeight)) ? Number(input.fontWeight) : 0,
            bgAudioPulse: input.bgAudioPulse !== undefined ? Boolean(input.bgAudioPulse) : true,
            bgAudioPulseStrength: Number.isFinite(Number(input.bgAudioPulseStrength)) ? Number(input.bgAudioPulseStrength) : 60,
            createdAt: existingIdx >= 0 ? all[existingIdx].createdAt : now,
            updatedAt: now,
        };
        if (existingIdx >= 0) all[existingIdx] = record;
        else all.unshift(record);
        writeJson(st, PRESETS_STORAGE_KEY, all.slice(0, 80));
        return record;
    }

    /** @param {string} id */
    function deletePreset(id) {
        const next = listPresets().filter((p) => p.id !== id);
        writeJson(st, PRESETS_STORAGE_KEY, next);
        const bindings = listBindings().filter((b) => b.presetId !== id);
        writeJson(st, BINDINGS_STORAGE_KEY, bindings);
        return true;
    }

    /** @returns {ScopeBinding[]} */
    function listBindings() {
        const arr = readJson(st, BINDINGS_STORAGE_KEY, []);
        return Array.isArray(arr) ? arr.filter((b) => b && b.scopeKey && b.presetId) : [];
    }

    /**
     * 将预设绑定到指定作用域（同一 scopeKey 覆盖更新）
     * @param {{ scopeKey: string, scopeType: PresetScopeType, scopeLabel: string, presetId: string }} input
     * @returns {ScopeBinding|null}
     */
    function bindPreset(input) {
        if (!input || !input.scopeKey || !input.presetId) return null;
        const all = listBindings();
        const idx = all.findIndex((b) => b.scopeKey === input.scopeKey);
        /** @type {ScopeBinding} */
        const rec = {
            scopeKey: String(input.scopeKey),
            scopeType: input.scopeType || 'global',
            scopeLabel: String(input.scopeLabel || input.scopeKey),
            presetId: String(input.presetId),
            updatedAt: Date.now(),
        };
        if (idx >= 0) all[idx] = rec;
        else all.unshift(rec);
        writeJson(st, BINDINGS_STORAGE_KEY, all.slice(0, 200));
        return rec;
    }

    /** @param {string} scopeKey */
    function unbindScope(scopeKey) {
        const next = listBindings().filter((b) => b.scopeKey !== scopeKey);
        writeJson(st, BINDINGS_STORAGE_KEY, next);
        return true;
    }

    /** 标记本次播放用户已手动切换临时样式（该曲播完前不被作用域预设顶掉） */
    function markTemporaryOverride(song) {
        _tempTrackKey = makeTrackScopeKey(song);
        _tempActive = true;
    }

    function clearTemporaryOverride() {
        _tempTrackKey = '';
        _tempActive = false;
    }

    /**
     * 按严格优先级解析当前曲目命中的预设：
     *   临时切换 → 单曲 → 歌单 → 歌手 → 全局
     * @param {{ song?: any, playlistId?: string, ignoreTemporary?: boolean }} ctx
     * @returns {{ preset: VisualPreset|null, binding: ScopeBinding|null, reason: 'temporary'|'track'|'playlist'|'artist'|'global'|'none' }}
     */
    function resolveForContext(ctx = {}) {
        const song = ctx.song || null;
        const trackKey = makeTrackScopeKey(song);
        if (!ctx.ignoreTemporary && _tempActive && trackKey && trackKey === _tempTrackKey) {
            return { preset: null, binding: null, reason: 'temporary' };
        }
        const bindings = listBindings();
        if (!bindings.length) return { preset: null, binding: null, reason: 'none' };
        const byScope = new Map(bindings.map((b) => [b.scopeKey, b]));
        const presets = new Map(listPresets().map((p) => [p.id, p]));

        /** @type {Array<[string, 'track'|'playlist'|'artist'|'global']>} */
        const candidates = [];
        if (trackKey) candidates.push([trackKey, 'track']);
        const plKey = makePlaylistScopeKey(ctx.playlistId || '');
        if (plKey) candidates.push([plKey, 'playlist']);
        const artistName = song && (song.artist || song.singer || '');
        const arKey = makeArtistScopeKey(artistName);
        if (arKey) candidates.push([arKey, 'artist']);
        candidates.push([makeGlobalScopeKey(), 'global']);

        for (const [k, reason] of candidates) {
            const b = byScope.get(k);
            if (!b) continue;
            const preset = presets.get(b.presetId);
            if (preset) return { preset, binding: b, reason };
        }
        return { preset: null, binding: null, reason: 'none' };
    }

    /** @param {string} modeId */
    function recordRecentMode(modeId) {
        const m = String(modeId || '').trim();
        if (!m) return [];
        const cur = getRecentModes().filter((x) => x !== m);
        cur.unshift(m);
        const trimmed = cur.slice(0, 8);
        writeJson(st, RECENT_MODES_STORAGE_KEY, trimmed);
        return trimmed;
    }

    /** @returns {string[]} */
    function getRecentModes() {
        const arr = readJson(st, RECENT_MODES_STORAGE_KEY, []);
        return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string' && x) : [];
    }

    /**
     * 保存断点续播快照（「上次听到这里」）
     * @param {{ title: string, artist?: string, album?: string, cover?: string, source?: string, id?: string, mid?: string, url?: string, currentTimeSec?: number, durationSec?: number, viewMode?: string, queuePreview?: Array<Record<string,any>> }} snap
     */
    function saveResumeSession(snap) {
        if (!snap || !snap.title) return false;
        // 只保存当前曲目之后的少量标识。下次播放重新取链，不保存签名地址或临时对象 URL。
        const queuePreview = [];
        if (Array.isArray(snap.queuePreview)) {
            for (const item of snap.queuePreview.slice(0, 11)) {
                if (!item?.title || !item.source) continue;
                const local = item.source === 'local';
                const url = local && String(item.url || '').startsWith('/local_music/') ? String(item.url) : '';
                if (local ? !url : !(item.id || item.mid || item.hash)) continue;
                queuePreview.push({
                    title: String(item.title), artist: String(item.artist || ''), album: String(item.album || ''),
                    source: String(item.source), id: String(item.id || ''), mid: String(item.mid || ''),
                    hash: String(item.hash || ''), url,
                });
            }
        }
        const payload = {
            title: String(snap.title || ''),
            artist: String(snap.artist || ''),
            album: String(snap.album || ''),
            cover: String(snap.cover || ''),
            source: String(snap.source || ''),
            id: String(snap.id || ''),
            mid: String(snap.mid || ''),
            url: String(snap.url || ''),
            currentTimeSec: Math.max(0, Number(snap.currentTimeSec) || 0),
            durationSec: Math.max(0, Number(snap.durationSec) || 0),
            viewMode: String(snap.viewMode || 'cover'),
            queuePreview,
            savedAt: Date.now(),
        };
        return writeJson(st, RESUME_SESSION_STORAGE_KEY, payload);
    }

    function loadResumeSession() {
        const obj = readJson(st, RESUME_SESSION_STORAGE_KEY, null);
        return (obj && typeof obj === 'object' && obj.title) ? obj : null;
    }

    return {
        listPresets,
        getPreset,
        savePreset,
        deletePreset,
        listBindings,
        bindPreset,
        unbindScope,
        markTemporaryOverride,
        clearTemporaryOverride,
        resolveForContext,
        recordRecentMode,
        getRecentModes,
        saveResumeSession,
        loadResumeSession,
    };
}

export const studioPresetStore = createPresetStore();
