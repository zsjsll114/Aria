/* ============================================================
 * core/library/trackIdentity.js — Aria 4.0 统一歌曲身份与跨源元数据覆写存储
 *
 * 设计要点（纯逻辑模块，无 DOM 依赖，支持直接单测）：
 *  1. 规范化歌曲身份键（canonicalTrackIdentity）：
 *     · 同名同歌手的本地 FLAC / QQ / 网易云 / 酷狗版本归为同一规范身份；
 *     · 严格保留版本标记（Live / 现场 / Cover / 翻唱 / Acoustic / Remix / Remaster / 伴奏 / Demo），
 *       避免现场版、翻唱版与原版混为一体。
 *  2. 跨源版本分组（groupRelatedVersions）：
 *     · 将多源候选划分为「同一版本的其他音源」与「其他演绎版本（Live / Remix / 翻唱等）」。
 *  3. Folia 式独立元数据覆写存储（trackIdentityStore）：
 *     · 支持按单曲独立指定封面（cover）、曲名（title）、歌手（artist）、专辑（album）、
 *       首选歌词源（lyricSource）与首选音频源（preferredAudioSource），随时一键恢复原始信息。
 * ============================================================ */

const STORAGE_KEY = 'aria_track_identity_v1';
const MAX_OVERRIDES = 300;

const VERSION_RULES = [
    { tag: 'live', label: 'Live', re: /\b(?:live|concert|unplugged|mtv)\b|现场|演唱会|音乐会|巡演/i },
    { tag: 'cover', label: '翻唱', re: /\bcover\b|翻唱/i },
    { tag: 'acoustic', label: '不插电', re: /\bacoustic\b|弹唱|吉他版|钢琴版|木吉他/i },
    { tag: 'remix', label: 'Remix', re: /\b(?:remix|mix|dj|edit|club|vip\s*mix)\b|混音|电音版/i },
    { tag: 'remaster', label: '重制版', re: /\bremaster(?:ed)?\b|重制|重置版/i },
    { tag: 'instrumental', label: '伴奏', re: /\b(?:instrumental|karaoke|off\s*vocal|inst\.?)\b|伴奏|纯音乐|消音/i },
    { tag: 'demo', label: 'Demo', re: /\bdemo\b|小样/i },
];

const NON_VERSION_PAREN_RE = /[([（【]\s*(?:feat\.?|ft\.?|featuring|prod\.?|official|hq|sq|explicit|single|deluxe|bonus|tv\s*size|full|ver\.?|version|主题曲|片尾曲|片头曲|插曲|影视原声)[^)\]）】]*[)\]）】]/gi;
const ANY_PAREN_RE = /[([（【][^)\]）】]*[)\]）】]/g;
const STRIP_PUNCT_RE = /[\s\-_·•—–~`'’"“”.,!?！？:：;；《》<>（）()[\]【】/\\|]+/g;

function safeStorage(custom) {
    if (custom) return custom;
    try {
        if (typeof localStorage !== 'undefined') return localStorage;
    } catch { /* 无 storage 环境 */ }
    return null;
}

/**
 * 从曲名中提取版本标记数组（规范排序去重）
 * @param {string} rawTitle
 * @returns {{ tag: string, label: string }}
 */
export function extractVersionTag(rawTitle) {
    const s = String(rawTitle || '').trim();
    if (!s) return { tag: '', label: '原版' };
    const matched = [];
    const labels = [];
    for (const rule of VERSION_RULES) {
        if (rule.re.test(s)) {
            matched.push(rule.tag);
            labels.push(rule.label);
        }
    }
    if (!matched.length) return { tag: '', label: '原版' };
    return {
        tag: matched.join('+'),
        label: labels.join(' · '),
    };
}

/**
 * 提取歌曲核心标题（剥离括号附属词与标点，保留主体歌名）
 * @param {string} rawTitle
 */
export function normalizeBaseTitle(rawTitle) {
    let s = String(rawTitle || '').trim();
    if (!s) return '';
    s = s.replace(NON_VERSION_PAREN_RE, ' ');
    /* 移除包含版本关键字的括号，以免与主歌名粘连；版本维度由 versionTag 单独编码 */
    s = s.replace(ANY_PAREN_RE, (seg) => {
        for (const rule of VERSION_RULES) {
            if (rule.re.test(seg)) return ' ';
        }
        return seg;
    });
    /* 剥离末尾 "- Live" / "- Remastered 2020" 类后缀 */
    s = s.replace(/\s*[-–—]\s*(?:live|acoustic|remix|remaster(?:ed)?|demo|instrumental|cover|现场|伴奏).*$/i, '');
    return s.toLowerCase().replace(STRIP_PUNCT_RE, '');
}

/**
 * 提取主歌手规范键
 * @param {string} rawArtist
 */
export function normalizePrimaryArtist(rawArtist) {
    const s = String(rawArtist || '').trim();
    if (!s) return '';
    const primary = s.split(/\s*(?:[/、,&;]|\bfeat\.?\b|\bft\.?\b|\bx\b)\s*/i)[0] || s;
    return primary.toLowerCase().replace(STRIP_PUNCT_RE, '');
}

/**
 * 计算曲目的统一身份描述
 * @param {any} song
 */
export function canonicalTrackIdentity(song) {
    if (!song || typeof song !== 'object') {
        return {
            key: '',
            workKey: '',
            exactKey: '',
            baseTitle: '',
            primaryArtist: '',
            versionTag: '',
            displayVersion: '原版',
        };
    }
    const rawTitle = String(song.title || song.song || song.name || '').trim();
    const rawArtist = String(song.artist || song.singer || '').trim();
    const ver = extractVersionTag(rawTitle);
    const baseTitle = normalizeBaseTitle(rawTitle);
    const primaryArtist = normalizePrimaryArtist(rawArtist);
    const workKey = baseTitle ? `work:${baseTitle}::${primaryArtist || '_'}` : '';
    const key = baseTitle ? `canon:${baseTitle}::${primaryArtist || '_'}::${ver.tag || 'studio'}` : '';
    const src = String(song.source || '').trim().toLowerCase();
    const id = String(song.mid || song.id || '').trim();
    const exactKey = (src && id) ? `exact:${src}:${id}` : '';
    return {
        key,
        workKey,
        exactKey,
        baseTitle,
        primaryArtist,
        versionTag: ver.tag,
        displayVersion: ver.label,
    };
}

/**
 * 将跨音源曲目按「同一作品」分组：区分同版本多源与不同演绎版本（Live/翻唱/Remix 等）
 * @param {Array<any>} tracks
 */
export function groupRelatedVersions(tracks) {
    const groups = new Map();
    const list = Array.isArray(tracks) ? tracks : [];
    for (const t of list) {
        if (!t || typeof t !== 'object') continue;
        const id = canonicalTrackIdentity(t);
        if (!id.workKey) continue;
        let g = groups.get(id.workKey);
        if (!g) {
            g = {
                workKey: id.workKey,
                canonicalKey: id.key,
                baseTitle: id.baseTitle,
                primaryArtist: id.primaryArtist,
                primary: t,
                sources: [t],
                versions: [],
            };
            groups.set(id.workKey, g);
            continue;
        }
        const primaryId = canonicalTrackIdentity(g.primary);
        if (id.key === primaryId.key) {
            const exists = g.sources.some((x) => (
                String(x.source || '') === String(t.source || '')
                && String(x.mid || x.id || '') === String(t.mid || t.id || '')
            ));
            if (!exists) g.sources.push(t);
        } else {
            g.versions.push({ ...t, _versionLabel: id.displayVersion });
        }
    }
    return Array.from(groups.values());
}

/**
 * 创建歌曲元数据覆写存储（独立指定封面 / 标题 / 歌手 / 专辑 / 歌词源 / 音频源）
 * @param {Storage|null} [storage]
 */
export function createTrackIdentityStore(storage) {
    const store = safeStorage(storage);

    function loadMap() {
        if (!store) return {};
        try {
            const raw = store.getItem(STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : {};
            return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
        } catch {
            return {};
        }
    }

    function saveMap(map) {
        if (!store) return;
        try {
            const keys = Object.keys(map);
            if (keys.length > MAX_OVERRIDES) {
                keys.sort((a, b) => (Number(map[b]?.updatedAt) || 0) - (Number(map[a]?.updatedAt) || 0));
                for (const k of keys.slice(MAX_OVERRIDES)) {
                    delete map[k];
                }
            }
            store.setItem(STORAGE_KEY, JSON.stringify(map));
        } catch { /* 忽略配额错误 */ }
    }

    function getOverride(song) {
        const id = canonicalTrackIdentity(song);
        if (!id.exactKey && !id.key) return null;
        const map = loadMap();
        return (id.exactKey && map[id.exactKey]) || (id.key && map[id.key]) || null;
    }

    /**
     * @param {any} song
     * @param {{ title?: string, artist?: string, album?: string, cover?: string, lyricSource?: string, preferredAudioSource?: string, matchedFrom?: string }} patch
     * @param {{ scope?: 'exact'|'canonical' }} [opts]
     */
    function saveOverride(song, patch, opts = {}) {
        const id = canonicalTrackIdentity(song);
        const key = (opts.scope === 'exact' && id.exactKey) ? id.exactKey : (id.key || id.exactKey);
        if (!key || !patch || typeof patch !== 'object') return null;
        const map = loadMap();
        const prev = map[key] || {};
        const next = {
            ...prev,
            key,
            canonicalKey: id.key,
            exactKey: id.exactKey,
            updatedAt: Date.now(),
        };
        const fields = ['title', 'artist', 'album', 'cover', 'lyricSource', 'preferredAudioSource', 'matchedFrom'];
        for (const f of fields) {
            if (f in patch) {
                const v = String(patch[f] || '').trim();
                if (v) next[f] = v;
                else delete next[f];
            }
        }
        const hasAnyField = fields.some((f) => Boolean(next[f]));
        if (!hasAnyField) {
            delete map[key];
            saveMap(map);
            return null;
        }
        map[key] = next;
        saveMap(map);
        return next;
    }

    function clearOverride(song) {
        const id = canonicalTrackIdentity(song);
        const map = loadMap();
        let removed = false;
        if (id.exactKey && map[id.exactKey]) { delete map[id.exactKey]; removed = true; }
        if (id.key && map[id.key]) { delete map[id.key]; removed = true; }
        if (removed) saveMap(map);
        return removed;
    }

    function hasOverride(song) {
        return Boolean(getOverride(song));
    }

    function listOverrides() {
        const map = loadMap();
        return Object.values(map).sort((a, b) => (Number(b?.updatedAt) || 0) - (Number(a?.updatedAt) || 0));
    }

    return {
        getOverride,
        saveOverride,
        clearOverride,
        hasOverride,
        listOverrides,
    };
}

export const trackIdentityStore = createTrackIdentityStore();
