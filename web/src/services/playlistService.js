/* ============================================================
 * services/playlistService.js — 本地自建歌单 CRUD（localStorage 持久化）
 *
 * 从 app/130-playlists.js 活实现抽取（2026-12-10 接管）：
 *  - 纯数据层，不依赖 DOM；通过 setPlaylistsSyncHook() 解耦后端防抖配置同步
 * ============================================================ */
import { PLAYLIST_STORAGE_KEY } from '../config/constants.js';
import { logCatch } from './log.js';

/** @type {(() => void) | null} */
let _onSavedHook = null;

/** 读取歌单列表 */
export function getPlaylists() {
	try {
		const parsed = JSON.parse(localStorage.getItem(PLAYLIST_STORAGE_KEY) || '[]');
		return Array.isArray(parsed) ? parsed : [];
	} catch (e) {
		logCatch('playlistService', e);
		return [];
	}
}

/** 保存歌单列表并通知后端同步钩子 */
export function savePlaylists(list) {
	const safeList = Array.isArray(list) ? list : [];
	localStorage.setItem(PLAYLIST_STORAGE_KEY, JSON.stringify(safeList));
	if (typeof _onSavedHook === 'function') _onSavedHook();
}

/** 生成歌单唯一 ID */
export function generatePlaylistId() {
	return 'pl_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
}

/** 创建新歌单（纯数据，返回新歌单列表） */
export function createPlaylistData(name) {
	const trimmed = String(name || '').trim();
	const playlists = getPlaylists();
	if (!trimmed) {
		return { success: false, error: '请输入歌单名称', playlists };
	}
	if (playlists.some((p) => p && p.name === trimmed)) {
		return { success: false, error: '已存在同名歌单', playlists };
	}
	playlists.unshift({
		id: generatePlaylistId(),
		name: trimmed,
		cover: '',
		songs: [],
		createdAt: Date.now(),
	});
	savePlaylists(playlists);
	return { success: true, playlists };
}

/** 删除歌单（纯数据，返回新歌单列表） */
export function deletePlaylistData(playlistId) {
	const playlists = getPlaylists().filter((p) => p && p.id !== playlistId);
	savePlaylists(playlists);
	return playlists;
}

/** 注册保存后的后端配置同步钩子（由 app 层启动时注入） */
export function setPlaylistsSyncHook(fn) {
	_onSavedHook = typeof fn === 'function' ? fn : null;
}

/** 仅用于单测重置同步钩子 */
export function _resetPlaylistServiceForTest() {
	_onSavedHook = null;
}
