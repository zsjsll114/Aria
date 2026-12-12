/* ============================================================
 * services/fontService.js — 自定义字体 IndexedDB 存储 + FontFace 注册
 *
 * 从 app/215-multilang-fonts.js 活实现抽取（2026-12-10 接管）：
 *  - 保留可变字体识别 isVariableFontFace()（补齐 { weight: '100 900' } 防合成仿粗掉帧）
 *  - 保留 family 与 label 双名注册（确保样式表与用户显示名均能命中）
 *  - 保留 fileName / size 元数据落库与 getFontFromDB() 单条读取
 * ============================================================ */
import { FONT_DB_NAME, FONT_STORE } from '../config/constants.js';
import { logCatch, logError } from './log.js';

/** @type {IDBDatabase | null} */
let fontDB = null;

/** 打开字体数据库 */
export function openFontDB() {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open(FONT_DB_NAME, 1);
		req.onupgradeneeded = (e) => {
			const db = /** @type {any} */ (e.target).result;
			if (!db.objectStoreNames.contains(FONT_STORE)) {
				db.createObjectStore(FONT_STORE, { keyPath: 'key' });
			}
		};
		req.onsuccess = (e) => {
			fontDB = /** @type {any} */ (e.target).result;
			resolve(fontDB);
		};
		req.onerror = () => reject(req.error);
	});
}

/** 获取当前已打开的 IndexedDB 实例 */
export function getFontDB() {
	return fontDB;
}

/** 保存字体及元数据到 IndexedDB */
export function saveFontToDB(key, family, label, buffer, fileName, size) {
	return new Promise((resolve, reject) => {
		if (!fontDB) {
			reject(new Error('fontDB not opened'));
			return;
		}
		const tx = fontDB.transaction([FONT_STORE], 'readwrite');
		tx.objectStore(FONT_STORE).put({ key, family, label, buffer, fileName, size });
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
	});
}

/** 获取所有已存储的字体 */
export function getAllFontsFromDB() {
	return new Promise((resolve, reject) => {
		if (!fontDB) {
			resolve([]);
			return;
		}
		const tx = fontDB.transaction([FONT_STORE], 'readonly');
		const req = tx.objectStore(FONT_STORE).getAll();
		req.onsuccess = () => resolve(req.result || []);
		req.onerror = () => reject(req.error);
	});
}

/** 按 key 获取单个已存储的字体记录 */
export function getFontFromDB(key) {
	return new Promise((resolve, reject) => {
		if (!fontDB) {
			resolve(null);
			return;
		}
		const tx = fontDB.transaction([FONT_STORE], 'readonly');
		const req = tx.objectStore(FONT_STORE).get(key);
		req.onsuccess = () => resolve(req.result || null);
		req.onerror = () => reject(req.error);
	});
}

/** 从 IndexedDB 删除字体 */
export function deleteFontFromDB(key) {
	return new Promise((resolve, reject) => {
		if (!fontDB) {
			resolve();
			return;
		}
		const tx = fontDB.transaction([FONT_STORE], 'readwrite');
		tx.objectStore(FONT_STORE).delete(key);
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
	});
}

/**
 * 识别可变字体（VF / Variable）：必须带 weight range 注册，否则停在默认 400 字重，
 * 界面 900 字重全靠浏览器合成仿粗，光栅化成本翻倍且观感发糊。
 */
export function isVariableFontFace(label, family, fileName) {
	return /(^|[-_.\s])vf([-_.\s]|$)|variable/i.test(`${label || ''} ${family || ''} ${fileName || ''}`);
}

/** 加载单个字体到 document.fonts（支持可变字重范围与 label 别名注册） */
export async function loadFontFace(_key, family, buffer, label = '', descriptors = null) {
	if (!descriptors && isVariableFontFace(label, family)) {
		descriptors = { weight: '100 900' };
	}
	try {
		const fontFace = descriptors ? new FontFace(family, buffer, descriptors) : new FontFace(family, buffer);
		await fontFace.load();
		document.fonts.add(fontFace);
		if (label && label !== family) {
			try {
				const lFace = descriptors ? new FontFace(label, buffer, descriptors) : new FontFace(label, buffer);
				await lFace.load();
				document.fonts.add(lFace);
			} catch (e) {
				logCatch('fontService', e);
			}
		}
		return true;
	} catch (e) {
		logError('fontService', '字体加载失败:', e);
		return false;
	}
}

/** 仅用于单测重置内部 DB 句柄 */
export function _resetFontServiceForTest() {
	fontDB = null;
}
