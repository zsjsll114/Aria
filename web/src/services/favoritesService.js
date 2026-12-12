/* ============================================================
 * services/favoritesService.js — 收藏夹 CRUD（localStorage 持久化 + 原文指纹 O(1) 缓存）
 *
 * 从 app/120-search-results.js 活实现抽取（2026-12-10 接管）：
 *  - 原文字符串指纹缓存，避免列表渲染期间重复 JSON.parse
 *  - 返回浅拷贝数组，防止调用方就地 splice/unshift 污染内部缓存
 *  - 提供 O(1) getFavoriteKeySet() 供收藏心形按钮与列表高亮热路径查询
 *  - 通过 setFavoritesSyncHook() 解耦后端防抖配置同步（不反向依赖 app/*）
 * ============================================================ */
import { FAV_STORAGE_KEY } from '../config/constants.js';
import { logCatch, logError } from './log.js';

let _favCacheRaw = null;
/** @type {any[]} */
let _favCacheList = [];
/** @type {Set<string>} */
let _favCacheKeySet = new Set();
/** @type {(() => void) | null} */
let _onSavedHook = null;

/** 生成歌曲唯一标识：在线歌曲用 source:id，本地文件用 local:url|title */
export function makeSongKey(song) {
	if (!song) return '';
	if (song.source && song.id) return `${song.source}:${song.id}`;
	return 'local:' + (song.url || song.title || '');
}

function _buildKeySet(list) {
	const nextSet = new Set();
	for (let i = 0; i < list.length; i++) {
		const item = list[i];
		if (!item) continue;
		const k = item.key || makeSongKey(item);
		if (k) nextSet.add(k);
	}
	return nextSet;
}

function _refreshFavCache() {
	try {
		const raw = localStorage.getItem(FAV_STORAGE_KEY) || '[]';
		if (raw === _favCacheRaw) return;
		const parsed = JSON.parse(raw);
		const list = Array.isArray(parsed) ? parsed : [];
		_favCacheRaw = raw;
		_favCacheList = list;
		_favCacheKeySet = _buildKeySet(list);
	} catch (e) {
		logCatch('favoritesService', e);
		_favCacheRaw = null;
		_favCacheList = [];
		_favCacheKeySet = new Set();
	}
}

/** 读取收藏列表（返回浅拷贝，避免外部就地修改污染缓存） */
export function getFavorites() {
	_refreshFavCache();
	return _favCacheList.slice();
}

/** 读取收藏歌曲 key 集合（O(1) 查询） */
export function getFavoriteKeySet() {
	_refreshFavCache();
	return _favCacheKeySet;
}

/** 持久化收藏列表并同步刷新内存缓存与后端同步钩子 */
export function saveFavorites(list) {
	try {
		const safeList = Array.isArray(list) ? list : [];
		const raw = JSON.stringify(safeList);
		localStorage.setItem(FAV_STORAGE_KEY, raw);
		_favCacheRaw = raw;
		_favCacheList = safeList.slice();
		_favCacheKeySet = _buildKeySet(safeList);
		if (typeof _onSavedHook === 'function') _onSavedHook();
	} catch (e) {
		logError('favoritesService', '保存收藏失败:', e);
	}
}

/** 注册保存后的后端配置同步钩子（由 app 层启动时注入） */
export function setFavoritesSyncHook(fn) {
	_onSavedHook = typeof fn === 'function' ? fn : null;
}

/** 仅用于单测重置模块内缓存 */
export function _resetFavoritesCacheForTest() {
	_favCacheRaw = null;
	_favCacheList = [];
	_favCacheKeySet = new Set();
	_onSavedHook = null;
}
