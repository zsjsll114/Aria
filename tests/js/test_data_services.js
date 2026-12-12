/* ============================================================
 * tests/js/test_data_services.js — 收藏 / 歌单 / 字体服务单测
 *
 * 覆盖 2026-12-10 接管的三项纯数据服务：
 *  - services/favoritesService.js（原文指纹 O(1) 缓存、浅拷贝隔离、key 生成、同步钩子）
 *  - services/playlistService.js（歌单 CRUD、重名保护、同步钩子）
 *  - services/fontService.js（可变字体识别、双名 FontFace 注册、IndexedDB 读写删）
 * ============================================================ */
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

function createMemoryStorage() {
	const map = new Map();
	return {
		getItem: (k) => (map.has(k) ? map.get(k) : null),
		setItem: (k, v) => { map.set(k, String(v)); },
		removeItem: (k) => { map.delete(k); },
		clear: () => { map.clear(); },
	};
}

globalThis.localStorage = createMemoryStorage();

const favSvc = await import('../../web/src/services/favoritesService.js');
const plSvc = await import('../../web/src/services/playlistService.js');
const fontSvc = await import('../../web/src/services/fontService.js');

describe('services/favoritesService', () => {
	beforeEach(() => {
		globalThis.localStorage.clear();
		favSvc._resetFavoritesCacheForTest();
	});

	it('makeSongKey 区分在线源与本地文件', () => {
		assert.equal(favSvc.makeSongKey({ source: 'qq', id: '00123' }), 'qq:00123');
		assert.equal(favSvc.makeSongKey({ url: '/local/a.flac', title: 'A' }), 'local:/local/a.flac');
		assert.equal(favSvc.makeSongKey({ title: 'OnlyTitle' }), 'local:OnlyTitle');
		assert.equal(favSvc.makeSongKey(null), '');
	});

	it('saveFavorites / getFavorites 返回浅拷贝、O(1) keySet 同步并触发同步钩子', () => {
		let syncCalls = 0;
		favSvc.setFavoritesSyncHook(() => { syncCalls++; });
		favSvc.saveFavorites([
			{ source: 'netease', id: '42', title: '夜曲' },
			{ key: 'custom:99', title: '自定义' },
		]);
		assert.equal(syncCalls, 1);
		const list = favSvc.getFavorites();
		assert.equal(list.length, 2);
		assert.equal(favSvc.getFavoriteKeySet().has('netease:42'), true);
		assert.equal(favSvc.getFavoriteKeySet().has('custom:99'), true);
		/* 外部就地修改返回数组不得污染内部缓存 */
		list.pop();
		assert.equal(favSvc.getFavorites().length, 2);
	});

	it('损坏 JSON 容错回退空数组且不抛错', () => {
		globalThis.localStorage.setItem('aria_favorites', '{bad json');
		assert.deepEqual(favSvc.getFavorites(), []);
		assert.equal(favSvc.getFavoriteKeySet().size, 0);
	});
});

describe('services/playlistService', () => {
	beforeEach(() => {
		globalThis.localStorage.clear();
		plSvc._resetPlaylistServiceForTest();
	});

	it('createPlaylistData / deletePlaylistData 完整 CRUD 与重名保护', () => {
		let syncCalls = 0;
		plSvc.setPlaylistsSyncHook(() => { syncCalls++; });
		const r1 = plSvc.createPlaylistData('  深夜开车  ');
		assert.equal(r1.success, true);
		assert.equal(r1.playlists.length, 1);
		assert.equal(r1.playlists[0].name, '深夜开车');
		assert.match(r1.playlists[0].id, /^pl_/);
		assert.equal(syncCalls, 1);

		const dup = plSvc.createPlaylistData('深夜开车');
		assert.equal(dup.success, false);
		assert.equal(syncCalls, 1);

		const empty = plSvc.createPlaylistData('   ');
		assert.equal(empty.success, false);

		const afterDel = plSvc.deletePlaylistData(r1.playlists[0].id);
		assert.equal(afterDel.length, 0);
		assert.equal(syncCalls, 2);
	});
});

describe('services/fontService', () => {
	beforeEach(() => {
		fontSvc._resetFontServiceForTest();
	});

	it('isVariableFontFace 准确识别 VF 与 Variable 字体', () => {
		assert.equal(fontSvc.isVariableFontFace('SourceHanSerifSC-VF', 'CustomFont_1'), true);
		assert.equal(fontSvc.isVariableFontFace('Inter Variable', 'Inter'), true);
		assert.equal(fontSvc.isVariableFontFace('Noto Sans SC', 'NotoSans'), false);
	});

	it('loadFontFace 为可变字体自动补齐 weight 100 900 并注册 family 与 label 双别名', async () => {
		const added = [];
		const calls = [];
		globalThis.FontFace = class FakeFontFace {
			constructor(family, buffer, descriptors) {
				this.family = family;
				this.buffer = buffer;
				this.descriptors = descriptors;
				calls.push({ family, descriptors });
			}
			async load() { return this; }
		};
		globalThis.document = {
			fonts: { add: (f) => added.push(f) },
		};
		const ok = await fontSvc.loadFontFace('k1', 'CustomFont_1', new ArrayBuffer(4), '思源宋体-VF');
		assert.equal(ok, true);
		assert.equal(added.length, 2);
		assert.deepEqual(calls[0], { family: 'CustomFont_1', descriptors: { weight: '100 900' } });
		assert.deepEqual(calls[1], { family: '思源宋体-VF', descriptors: { weight: '100 900' } });
	});

	it('IndexedDB 读写删全流程闭环', async () => {
		const store = new Map();
		const fakeDb = {
			objectStoreNames: { contains: () => true },
			createObjectStore: () => {},
			transaction: () => {
				const tx = {
					oncomplete: null,
					onerror: null,
					objectStore: () => ({
						put: (row) => {
							store.set(row.key, row);
							queueMicrotask(() => tx.oncomplete && tx.oncomplete());
						},
						delete: (k) => {
							store.delete(k);
							queueMicrotask(() => tx.oncomplete && tx.oncomplete());
						},
						get: (k) => {
							const req = { result: null, onsuccess: null, onerror: null };
							queueMicrotask(() => { req.result = store.get(k); req.onsuccess && req.onsuccess(); });
							return req;
						},
						getAll: () => {
							const req = { result: null, onsuccess: null, onerror: null };
							queueMicrotask(() => { req.result = [...store.values()]; req.onsuccess && req.onsuccess(); });
							return req;
						},
					}),
				};
				return tx;
			},
		};
		globalThis.indexedDB = {
			open: () => {
				const req = { onupgradeneeded: null, onsuccess: null, onerror: null };
				queueMicrotask(() => {
					req.onupgradeneeded && req.onupgradeneeded({ target: { result: fakeDb } });
					req.onsuccess && req.onsuccess({ target: { result: fakeDb } });
				});
				return req;
			},
		};
		await fontSvc.openFontDB();
		await fontSvc.saveFontToDB('f1', 'Fam1', 'Label1', null, 'demo.ttf', 1024);
		const one = await fontSvc.getFontFromDB('f1');
		assert.equal(one.fileName, 'demo.ttf');
		assert.equal(one.size, 1024);
		const all = await fontSvc.getAllFontsFromDB();
		assert.equal(all.length, 1);
		await fontSvc.deleteFontFromDB('f1');
		assert.equal((await fontSvc.getAllFontsFromDB()).length, 0);
	});
});
