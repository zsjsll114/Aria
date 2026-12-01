/* ============================================================
 * core/workspaceRouter.js — 统一导航历史状态机（Stage ↔ 发现 / 曲库）
 *
 * 零 DOM 依赖，提供完整的浏览器式 后退 ← / 前进 → 历史栈：
 *  1. 任何页面（含「正在播放」舞台、发现、曲库、搜索结果、歌手页）都进入同一条线性历史。
 *  2. 每次跳转记录前一个位置的 scrollTop，后退/前进可精准恢复。
 *  3. 导出 PERSISTABLE_ROUTES 供壳层记忆「上次关闭时所在位置」。
 * ============================================================ */

/** 9 个接入工作区玻璃层的内容浮层 ID（均保留为 document.body 直接子元素，不破坏既有测试） */
export const HUB_OVERLAY_IDS = Object.freeze([
    'rankingsOverlay',
    'hotPlaylistsOverlay',
    'modMarketplaceOverlay',
    'roamingOverlay',
    'playlistsOverlay',
    'favoritesOverlay',
    'recentOverlay',
    'statsOverlay',
    'searchOverlay',
    'artistOverlay',
    'audioRecognizeOverlay',
    'lyricSearchOverlay',
    'settingsOverlay',
]);

/** 发现分组（顶栏已有统一全局搜索框，侧栏不再重复放「搜索音乐」） */
export const DISCOVER_TABS = Object.freeze([
    { id: 'daily', label: '每日推荐', overlayId: 'rankingsOverlay' },
    { id: 'hotPlaylists', label: '热门歌单', overlayId: 'hotPlaylistsOverlay' },
    { id: 'roaming', label: '听歌漫游', overlayId: 'roamingOverlay' },
    { id: 'rankings', label: '音乐榜单', overlayId: 'rankingsOverlay' },
    { id: 'mods', label: '模组市场', overlayId: 'modMarketplaceOverlay' },
    { id: 'lyricSearch', label: '以词寻歌', overlayId: 'lyricSearchOverlay' },
    { id: 'recognize', label: '听歌识曲', overlayId: 'audioRecognizeOverlay' },
]);

/** 曲库分组 */
export const LIBRARY_TABS = Object.freeze([
    { id: 'playlists', label: '我的歌单', overlayId: 'playlistsOverlay' },
    { id: 'favorites', label: '我喜欢的歌', overlayId: 'favoritesOverlay' },
    { id: 'recent', label: '最近播放', overlayId: 'recentOverlay' },
    { id: 'stats', label: '听歌统计', overlayId: 'statsOverlay' },
]);

/** 独立深钻子页 */
export const SUBPAGE_META = Object.freeze({
    artist: { overlayId: 'artistOverlay', label: '歌手主页', defaultWorkspace: 'discover' },
});

/** 支持「记住上次关闭位置」的路由集合 */
export const PERSISTABLE_ROUTES = Object.freeze([
    'stage',
    'daily',
    'hotPlaylists',
    'roaming',
    'rankings',
    'mods',
    'lyricSearch',
    'recognize',
    'playlists',
    'favorites',
    'recent',
    'stats',
    'settings',
]);

/**
 * 视图定义表：routeId -> { workspace, overlayId, label, isSubpage }
 * @type {Record<string, { workspace: 'discover'|'library'|'settings', overlayId: string, label: string, isSubpage: boolean }>}
 */
export const ROUTE_META = Object.freeze({
    daily: { workspace: 'discover', overlayId: 'rankingsOverlay', label: '每日推荐', isSubpage: false },
    hotPlaylists: { workspace: 'discover', overlayId: 'hotPlaylistsOverlay', label: '热门歌单', isSubpage: false },
    roaming: { workspace: 'discover', overlayId: 'roamingOverlay', label: '听歌漫游', isSubpage: false },
    rankings: { workspace: 'discover', overlayId: 'rankingsOverlay', label: '音乐榜单', isSubpage: false },
    mods: { workspace: 'discover', overlayId: 'modMarketplaceOverlay', label: '模组市场', isSubpage: false },
    search: { workspace: 'discover', overlayId: 'searchOverlay', label: '搜索音乐', isSubpage: false },
    lyricSearch: { workspace: 'discover', overlayId: 'lyricSearchOverlay', label: '以词寻歌', isSubpage: false },
    recognize: { workspace: 'discover', overlayId: 'audioRecognizeOverlay', label: '听歌识曲', isSubpage: false },
    playlists: { workspace: 'library', overlayId: 'playlistsOverlay', label: '我的歌单', isSubpage: false },
    favorites: { workspace: 'library', overlayId: 'favoritesOverlay', label: '我喜欢的歌', isSubpage: false },
    recent: { workspace: 'library', overlayId: 'recentOverlay', label: '最近播放', isSubpage: false },
    stats: { workspace: 'library', overlayId: 'statsOverlay', label: '听歌统计', isSubpage: false },
    artist: { workspace: 'discover', overlayId: 'artistOverlay', label: '歌手主页', isSubpage: true },
    settings: { workspace: 'settings', overlayId: 'settingsOverlay', label: '设置', isSubpage: false },
});

const MAX_HISTORY = 50;

/**
 * 按 overlayId 推断默认路由（用于外部直接点击原有按钮打开浮层时的反向同步）
 * @param {string} overlayId
 * @param {{ isDaily?: boolean }} [hints]
 * @returns {string|null}
 */
export function routeForOverlay(overlayId, hints = {}) {
    switch (overlayId) {
        case 'rankingsOverlay': return hints.isDaily ? 'daily' : 'rankings';
        case 'hotPlaylistsOverlay': return 'hotPlaylists';
        case 'modMarketplaceOverlay': return 'mods';
        case 'roamingOverlay': return 'roaming';
        case 'audioRecognizeOverlay': return 'recognize';
        case 'playlistsOverlay': return 'playlists';
        case 'favoritesOverlay': return 'favorites';
        case 'recentOverlay': return 'recent';
        case 'statsOverlay': return 'stats';
        case 'searchOverlay': return 'search';
        case 'lyricSearchOverlay': return 'lyricSearch';
        case 'artistOverlay': return 'artist';
        case 'settingsOverlay': return 'settings';
        default: return null;
    }
}

/**
 * 创建统一路由与后退/前进历史状态机（纯逻辑，零 DOM 依赖）
 */
export function createWorkspaceRouter() {
    /** @type {{ route: string, workspace: 'stage'|'discover'|'library'|'settings', label: string, subTitle: string, query: string, scrollTop: number }} */
    const STAGE_ENTRY = {
        route: 'stage',
        workspace: 'stage',
        label: '正在播放',
        subTitle: '',
        query: '',
        scrollTop: 0,
    };
    let history = [{ ...STAGE_ENTRY }];
    let index = 0;
    let lastDiscoverTab = 'daily';
    let lastLibraryTab = 'playlists';
    /** @type {Set<(snap: ReturnType<typeof snapshot>) => void>} */
    const listeners = new Set();

    function snapshot() {
        const cur = history[index] || history[0] || STAGE_ENTRY;
        const prev = index > 0 ? (history[index - 1] || null) : null;
        const next = index < history.length - 1 ? (history[index + 1] || null) : null;
        return {
            workspace: cur.workspace,
            inHub: cur.workspace !== 'stage',
            route: cur.route === 'stage' ? null : cur.route,
            activeKey: cur.route,
            current: { ...cur },
            prev: prev ? { ...prev } : null,
            next: next ? { ...next } : null,
            canGoBack: index > 0,
            canGoForward: index < history.length - 1,
            depth: index + 1,
            historyLength: history.length,
            lastDiscoverTab,
            lastLibraryTab,
        };
    }

    function emit() {
        const s = snapshot();
        listeners.forEach((fn) => {
            try { fn(s); } catch (_) { /* 单个订阅者异常不阻断通知 */ }
        });
    }

    /**
     * @param {{ route: string, workspace: 'stage'|'discover'|'library'|'settings', label: string, subTitle: string, query: string, scrollTop: number }} entry
     * @param {{ replace?: boolean, resetStack?: boolean }} [opts]
     */
    function commitEntry(entry, opts = {}) {
        const cur = history[index];
        /* 同路由同参数点击不重复压栈 */
        if (cur && cur.route === entry.route && cur.subTitle === entry.subTitle && cur.query === entry.query) {
            history[index] = { ...cur, ...entry, scrollTop: cur.scrollTop };
            emit();
            return snapshot();
        }
        if (opts.replace) {
            history[index] = entry;
            history = history.slice(0, index + 1);
            emit();
            return snapshot();
        }
        /* 截断前进分支后压入新节点 */
        history = history.slice(0, index + 1);
        history.push(entry);
        if (history.length > MAX_HISTORY) {
            history.shift();
        }
        index = history.length - 1;
        emit();
        return snapshot();
    }

    /**
     * 切回沉浸舞台（同样写入历史，支持 ← 退回刚才逛的页面、→ 回到舞台）
     * @param {{ replace?: boolean }} [opts]
     */
    function toStage(opts = {}) {
        return commitEntry({
            route: 'stage',
            workspace: 'stage',
            label: '正在播放',
            subTitle: '',
            query: '',
            scrollTop: 0,
        }, opts);
    }

    /**
     * 切换顶层工作区（stage / discover / library）
     * @param {'stage'|'discover'|'library'} target
     */
    function setWorkspace(target) {
        if (target === 'stage') return toStage();
        if (target !== 'discover' && target !== 'library') return snapshot();
        const tab = target === 'discover' ? lastDiscoverTab : lastLibraryTab;
        return navigate(tab);
    }

    /**
     * 导航到某个具体路由
     * @param {string} route
     * @param {{ resetStack?: boolean, replace?: boolean, subTitle?: string, query?: string, scrollTop?: number, workspace?: 'discover'|'library' }} [opts]
     */
    function navigate(route, opts = {}) {
        if (route === 'stage') return toStage(opts.replace !== undefined ? { replace: opts.replace } : {});
        const meta = ROUTE_META[route];
        if (!meta) return snapshot();

        const curWs = history[index]?.workspace || 'stage';
        const resolvedWs = opts.workspace
            || (meta.isSubpage && curWs !== 'stage' ? curWs : meta.workspace);

        if (!meta.isSubpage && route !== 'search') {
            if (resolvedWs === 'discover') lastDiscoverTab = route;
            else if (resolvedWs === 'library') lastLibraryTab = route;
        }

        const entry = {
            route,
            workspace: resolvedWs,
            label: meta.label,
            subTitle: opts.subTitle || '',
            query: opts.query || '',
            scrollTop: typeof opts.scrollTop === 'number' && Number.isFinite(opts.scrollTop) ? opts.scrollTop : 0,
        };

        return commitEntry(entry, opts);
    }

    /** 记录当前历史节点的滚动位置 @param {number} scrollTop */
    function saveScrollTop(scrollTop) {
        const cur = history[index];
        if (!cur) return;
        const n = Number(scrollTop);
        if (Number.isFinite(n) && n >= 0) {
            cur.scrollTop = n;
        }
    }

    /** 后退一步（浏览器式历史后退） */
    function back() {
        if (index > 0) {
            index -= 1;
            emit();
        }
        return snapshot();
    }

    /** 前进一步（浏览器式历史前进） */
    function forward() {
        if (index < history.length - 1) {
            index += 1;
            emit();
        }
        return snapshot();
    }

    /** @param {(snap: ReturnType<typeof snapshot>) => void} fn */
    function subscribe(fn) {
        if (typeof fn !== 'function') return () => {};
        listeners.add(fn);
        return () => { listeners.delete(fn); };
    }

    return {
        snapshot,
        toStage,
        setWorkspace,
        navigate,
        saveScrollTop,
        back,
        forward,
        subscribe,
    };
}
