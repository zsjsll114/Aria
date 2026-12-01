/* ============================================================
 * 215-multilang-fonts.js — 由 src/app.js 拆分自动生成（split_app.js）
 * 来源区间: 原第 13015-13952 行 | 单元数: 28
 * 参照源 web/src/app.js 已删除（拆分完成，勿按旧行号定位）；仅改分片
 * ============================================================ */
import { FONT_DB_NAME, FONT_STORE } from '../config/constants.js';
import { DROPDOWN_OPTIONS, FONT_FAMILY_MAP, FONT_LOCAL_NAMES, LANG_INFO, langFamilyName } from './10-config-state.js';
import { saveSettings } from './180-boot-config.js';
import { setSettingValue } from './190-settings-fontsize.js';
import { applyFontFamily, applyModeFontFamily, writeFontFamilyStyle } from './210-color-multilang.js';
import { resolveDtkFontFamily, syncDesktopLyricsFont } from './250-desktop-lyrics.js';
import { showSettingsHint } from './220-shortcuts-viewmode.js';
import { normalizeFontKey } from '../core/settingsStore.js';
import { mountDropdown } from '../ui/settingsPrimitives.js';
import { syncModeOverrideBadges } from '../ui/settingsRenderer.js';
import { logInfo, logWarn, logError, logCatch } from '../services/log.js';
import { esc } from '../utils/formatters.js';

/* ========== 高级字体设置：按语言 Unicode 范围注入 @font-face ========== */
/* MULTILANG_FAMILY、multilangFontFaces、advFontsGeneration 已提升至顶部 */
/* ★ 按行检测歌词语言（用于多语言字体整行生效）：
         * 日文与中文共享 CJK 统一表意文字码位（如"歌""楽"等繁体/共通汉字），
         * 仅靠 unicode-range 无法区分——同一汉字会同时命中中/日两个 face，
         * 导致日文歌词里假名用日文字体、汉字却落到中文字体。
         * 解决方案：检测整行文本语言，给歌词行打 data-line-lang 标记，
         * 由 CSS 把该语言的字体族提到 font-family 列表最前（日文 face 同时扩展了汉字范围）。
         * 检测优先级：假名→日文；谚文→韩文；仅汉字→中文（中日共码时无法判定，按中文处理） */
function detectLineLang(text) {
            if (!text) return null;
            const adv = appSettings.interface && appSettings.interface.advancedFonts;
            if (!adv || !adv.enabled || !adv.fonts) return null;
            const f = adv.fonts;
            const configured = (k) => f[k] && f[k] !== 'default';
            if (/[\u3041-\u309F\u30A0-\u30FF\u31F0-\u31FF\uFF66-\uFF9D]/.test(text)) {
                return configured('ja') ? 'ja' : null;
            }
            if (/[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/.test(text)) {
                return configured('ko') ? 'ko' : null;
            }
            if (/[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF]/.test(text)) {
                return configured('zh') ? 'zh' : null;
            }
            return null;
        }

if (typeof window !== 'undefined') Aria.__detectLineLang = detectLineLang;
if (typeof window !== 'undefined') Aria.__ensureFontLoaded = ensureFontLoaded;

/* 为已渲染的歌词行补打/清除 data-line-lang 标记（应用字体设置后刷新用） */
function markRenderedLineLangs() {
            if (typeof document === 'undefined') return;
            document.querySelectorAll('.lrc-original').forEach(el => {
                const lang = detectLineLang(el.textContent || '');
                if (lang) el.dataset.lineLang = lang;
                else el.removeAttribute('data-line-lang');
            });
        }

/* 移除旧的多语言 @font-face（CSS + FontFace API） */
function removeAdvancedFontFaces() {
            const oldStyle = typeof document !== 'undefined' ? document.getElementById('adv-font-style') : null;
            if (oldStyle) oldStyle.textContent = '';
            /* 移除通过 FontFace API 注册的多语言字体 */
            multilangFontFaces.forEach(f => document.fonts.delete(f));
            multilangFontFaces = [];
        }

/* 获取字体显示名称（用于下拉选项 label） */
function getFontLabel(fontKey) {
            if (customFonts[fontKey]) return customFonts[fontKey].label;
            const opt = DROPDOWN_OPTIONS.fontFamily.find(o => o.value === fontKey);
            return opt ? opt.label : fontKey;
        }

/* 生成所有可选字体选项（内置 + 自定义）
           ★ 用于"字体设置"内的下拉（全局字体 / 各语言字体）：这里的 default 就是
           "使用全局默认字体"，不应出现"跟随字体设置"这种相对表述（那是外观设置里
           模式字体下拉的专属选项，表示该模式跟随全局字体） */
function getAllFontOptions() {
            const opts = [{ value: 'default', label: '默认（全局字体）' }, ...DROPDOWN_OPTIONS.fontFamily.filter(o => o.value !== 'default')];
            Object.values(customFonts).forEach(cf => {
                opts.push({ value: cf.key, label: cf.label });
            });
            return opts;
        }

/* 应用高级字体设置：为每种语言生成 @font-face + unicode-range */
async function applyAdvancedFonts() {
            const adv = appSettings.interface.advancedFonts;
            if (!adv || !adv.enabled) {
                removeAdvancedFontFaces();
                const gKey = appSettings.interface && appSettings.interface.fontFamily;
                if (typeof document !== 'undefined') {
                    if (gKey && gKey !== 'default' && gKey !== 'inherit') {
                        const curFF = document.documentElement.style.getPropertyValue('--app-font-family').trim();
                        if (curFF) document.documentElement.style.setProperty('--aria-user-font-family', curFF);
                    } else {
                        document.documentElement.style.removeProperty('--aria-user-font-family');
                    }
                }
                /* 恢复全局字体（统一走 210-color-multilang.js 的唯一模板） */
                if (typeof document !== 'undefined' && document.getElementById('font-family-style')) {
                    writeFontFamilyStyle('var(--app-font-family)');
                }
                return;
            }

            /* 防竞态：递增 generation，后续异步操作前检查是否已过期 */
            const gen = ++advFontsGeneration;

            /* 清理旧的 @font-face */
            removeAdvancedFontFaces();

            let cssRules = '';
            /* ★ 自定义字体策略：FontFace API 注册（按语言带 unicode-range），系统字体用 CSS local()
             * 同一 buffer 不重复嵌入 base64，避免 CSS 膨胀导致全局卡顿
             * ★ 每种语言使用独立字体族名（MultiLangFont-<lang>），避免所有语言共用
             *   MULTILANG_FAMILY 造成 face 互相覆盖/回退到错误字体 */
            const customFontTasks = [];
            const usedFams = [];
            /* ★ 语言 → 字体族 映射：供按行语言 CSS 规则使用（见 detectLineLang） */
            const langToFam = {};
            /* ★ 仅当中文字体也已配置时才为日文 face 扩展汉字范围：
             * 日文歌词的"歌""楽"等汉字与中文共享 CJK 统一表意文字码位，
             * 日文 face 若不含汉字范围，这些字符会落到中文字体/全局字体上，
             * 造成同一行"假名衬线、汉字像素"的混排 */
            const zhConfigured = adv.fonts.zh && adv.fonts.zh !== 'default';

            for (const [langCode, info] of Object.entries(LANG_INFO)) {
                const fontKey = adv.fonts[langCode] || 'default';
                if (fontKey === 'default') continue;

                const fam = langFamilyName(langCode);
                /* ★ 日文 face 扩展覆盖 CJK 汉字区（仅当中文字体同时启用，
                 *   避免只配日文字体时接管全部界面汉字） */
                let range = info.range;
                if (langCode === 'ja' && zhConfigured) {
                    range += ', U+4E00-9FFF, U+3400-4DBF, U+F900-FAFF';
                }
                langToFam[langCode] = fam;
                const cf = customFonts[fontKey] || Object.values(customFonts).find(c => c.key === fontKey || c.family === fontKey || c.label === fontKey);
                if (cf && (cf.url || cf.buffer || cf._fromDb)) {
                    /* 自定义字体：收集任务，稍后通过 FontFace API 注册（独立字体族名，URL 源天然按需加载） */
                    customFontTasks.push({ langCode, fam, cf, range });
                    usedFams.push(fam);
                } else {
                    /* 系统字体：生成 @font-face local() 规则 */
                    let localSrc;
                    if (FONT_LOCAL_NAMES[fontKey]) {
                        localSrc = FONT_LOCAL_NAMES[fontKey].map(n => `local('${n}')`).join(', ');
                    } else if (cf && cf.family) {
                        localSrc = `local('${cf.family}'), local('${cf.label}')`;
                    }
                    if (localSrc) {
                        cssRules += `@font-face { font-family: '${fam}'; src: ${localSrc}; unicode-range: ${range}; }\n`;
                        usedFams.push(fam);
                    }
                }
            }

            /* 先注入系统字体的 CSS @font-face 规则（同步生效） */
            let style = document.getElementById('adv-font-style');
            if (!style) {
                style = document.createElement('style');
                style.id = 'adv-font-style';
                document.head.appendChild(style);
            }
            style.textContent = cssRules;

            /* 应用全局 font-family：各语言独立字体族优先，回退到全局字体 */
            const globalFF = document.documentElement.style.getPropertyValue('--app-font-family') || FONT_FAMILY_MAP.default;
            const headFF = usedFams.length ? usedFams.map(f => `'${f}'`).join(', ') + ', ' + globalFF : globalFF;
            const gFontKey = appSettings.interface && appSettings.interface.fontFamily;
            if (usedFams.length > 0 || (gFontKey && gFontKey !== 'default' && gFontKey !== 'inherit')) {
                document.documentElement.style.setProperty('--aria-user-font-family', headFF);
            } else {
                document.documentElement.style.removeProperty('--aria-user-font-family');
            }
            /* ★ 供预览框等消费：仅各语言字体族（不含全局回退），其自行拼接回退 */
            if (typeof window !== 'undefined') Aria.__multilangFamilyList = usedFams.map(f => `'${f}'`).join(', ');
            document.documentElement.style.setProperty('--app-multilang-fonts', usedFams.map(f => `'${f}'`).join(', '));
            /* ★ 导出语言 → 字体族映射（预览引擎按行语言规则消费） */
            if (typeof window !== 'undefined') Aria.__multilangFamMap = langToFam;
            /* ★ 按行语言规则：把该行语言的字体族提到 font-family 最前，
             * 整行（含与中文共享码位的汉字）统一使用同一字体，属性选择器优先级高于类选择器 */
            let lineLangRules = '';
            for (const lc in langToFam) {
                lineLangRules += `
                .lrc-original[data-line-lang="${lc}"],
                .lrc-original[data-line-lang="${lc}"] * {
                    font-family: '${langToFam[lc]}', ${headFF} !important;
                }`;
            }
            writeFontFamilyStyle(headFF, lineLangRules);

            /* 异步注册自定义字体（并行，带防竞态检查；URL 源交给浏览器按 unicode-range 按需拉取） */
            if (customFontTasks.length > 0) {
                const registerPromises = customFontTasks.map(({ langCode, fam, cf, range }) => {
                    return (async () => {
                        try {
                            const descriptors = isVariableFontFace(cf.label, cf.family, cf.fileName)
                                ? { unicodeRange: range, weight: '100 900', display: 'swap' }
                                : { unicodeRange: range, display: 'swap' };
                            let face = null;
                            if (cf.url) {
                                const safeUrl = String(cf.url).replace(/"/g, '%22');
                                face = new FontFace(fam, `url("${safeUrl}")`, descriptors);
                                if (gen !== advFontsGeneration) return;
                                document.fonts.add(face);
                                multilangFontFaces.push(face);
                            } else {
                                let buf = cf.buffer;
                                if (!buf && cf._fromDb) {
                                    const rec = await getFontFromDB(cf.key);
                                    buf = rec && rec.buffer ? rec.buffer : null;
                                }
                                if (!buf || gen !== advFontsGeneration) return;
                                face = new FontFace(fam, buf, descriptors);
                                await face.load();
                                if (gen !== advFontsGeneration) return;
                                document.fonts.add(face);
                                multilangFontFaces.push(face);
                            }
                        } catch (e) {
                            logWarn('multilangFonts', '自定义字体注册多语言失败 (' + langCode + '):', e);
                        }
                    })();
                });
                await Promise.all(registerPromises);
            }

            /* ★ 刷新已渲染歌词行的语言标记（播放中调整字体设置时立即生效） */
            markRenderedLineLangs();
        }

/* 构建高级字体设置区域 UI */
function buildAdvancedFontUI() {
            const container = typeof document !== 'undefined' ? document.getElementById('advancedFontsSection') : null;
            if (!container) return;
            const adv = appSettings.interface.advancedFonts;
            let html = '';
            for (const [langCode, info] of Object.entries(LANG_INFO)) {
                const currentFont = (adv.fonts && adv.fonts[langCode]) || 'default';
                html += `<div class="adv-font-row">
                    <div class="adv-font-info">
                        <div class="adv-font-lang">${esc(info.name)}</div>
                        <div class="adv-font-preview" id="advFontPreview-${langCode}" style="font-family: ${getPreviewFontFamily(currentFont)} !important;">${info.preview}</div>
                    </div>
                    <div class="setting-dropdown" id="dropdown-advFont-${langCode}" data-lang="${langCode}"></div>
                </div>`;
            }
            container.innerHTML = html;

            /* 为每个语言下拉初始化选项 */
            for (const langCode of Object.keys(LANG_INFO)) {
                initAdvFontDropdown(langCode);
            }
        }

/* 获取预览文本的内联 font-family */
function getPreviewFontFamily(fontKey) {
            if (fontKey === 'default') return 'inherit';
            if (customFonts[fontKey]) return `'${customFonts[fontKey].family}', sans-serif`;
            return FONT_FAMILY_MAP[fontKey] || 'inherit';
        }

/* 应用单个语言字体的选择状态并持久化 */
function applyAdvFontSelection(langCode, optVal) {
            if (!appSettings.interface.advancedFonts.fonts) {
                appSettings.interface.advancedFonts.fonts = {};
            }
            appSettings.interface.advancedFonts.fonts[langCode] = optVal;
            ensureFontLoaded(optVal);
            const preview = typeof document !== 'undefined' ? document.getElementById(`advFontPreview-${langCode}`) : null;
            if (preview) preview.style.setProperty('font-family', getPreviewFontFamily(optVal), 'important');
            applyAdvancedFonts();
            saveSettings();
        }

function renderAdvFontDropdown(dd, langCode) {
            if (!dd) return;
            const adv = appSettings.interface.advancedFonts;
            const currentVal = (adv.fonts && adv.fonts[langCode]) || 'default';
            const options = getAllFontOptions();
            mountDropdown(dd, options, currentVal, {
                placeholder: '默认（全局字体）',
                onSelect: (opt) => applyAdvFontSelection(langCode, opt.value),
            });
            const preview = typeof document !== 'undefined' ? document.getElementById(`advFontPreview-${langCode}`) : null;
            if (preview) preview.style.setProperty('font-family', getPreviewFontFamily(currentVal), 'important');
        }

/* 初始化单个语言字体下拉 */
function initAdvFontDropdown(langCode) {
            const dd = typeof document !== 'undefined' ? document.getElementById(`dropdown-advFont-${langCode}`) : null;
            renderAdvFontDropdown(dd, langCode);
        }

/* 刷新高级字体下拉（自定义字体增删后调用） */
function refreshAdvancedFontDropdowns() {
            const container = typeof document !== 'undefined' ? document.getElementById('advancedFontsSection') : null;
            if (!container) return;
            for (const langCode of Object.keys(LANG_INFO)) {
                const dd = typeof document !== 'undefined' ? document.getElementById(`dropdown-advFont-${langCode}`) : null;
                if (dd) renderAdvFontDropdown(dd, langCode);
            }
        }

/* ========== 自定义字体导入与全生命周期管理（IndexedDB + 本地磁盘持久化 + FontFace API） ========== */
globalThis.fontDB = null;

function openFontDB() {
            return new Promise((resolve, reject) => {
                const req = indexedDB.open(FONT_DB_NAME, 1);
                req.onupgradeneeded = (e) => {
                    const db = e.target.result;
                    if (!db.objectStoreNames.contains(FONT_STORE)) {
                        db.createObjectStore(FONT_STORE, { keyPath: 'key' });
                    }
                };
                req.onsuccess = (e) => { fontDB = e.target.result; resolve(fontDB); };
                req.onerror = () => reject(req.error);
            });
        }

function saveFontToDB(key, family, label, buffer, fileName, size) {
            return new Promise((resolve, reject) => {
                const tx = fontDB.transaction([FONT_STORE], 'readwrite');
                tx.objectStore(FONT_STORE).put({ key, family, label, buffer, fileName, size });
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
        }

function getAllFontsFromDB() {
            return new Promise((resolve, reject) => {
                const tx = fontDB.transaction([FONT_STORE], 'readonly');
                const req = tx.objectStore(FONT_STORE).getAll();
                req.onsuccess = () => resolve(req.result || []);
                req.onerror = () => reject(req.error);
            });
        }

function getFontFromDB(key) {
            return new Promise((resolve, reject) => {
                if (!fontDB) { resolve(null); return; }
                const tx = fontDB.transaction([FONT_STORE], 'readonly');
                const req = tx.objectStore(FONT_STORE).get(key);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => reject(req.error);
            });
        }

function stableDiskFontKey(fileName) {
            let h = 2166136261;
            const s = String(fileName || '');
            for (let i = 0; i < s.length; i++) {
                h ^= s.charCodeAt(i);
                h = Math.imul(h, 16777619);
            }
            return 'custom_disk_' + (h >>> 0).toString(36);
        }

function registerLazyUrlFontFace(family, url, label = '', fileName = '', descriptors = null) {
            if (!descriptors) {
                descriptors = isVariableFontFace(label, family, fileName)
                    ? { weight: '100 900', display: 'swap' }
                    : { display: 'swap' };
            }
            const safeUrl = String(url).replace(/"/g, '%22');
            const src = `url("${safeUrl}")`;
            try {
                const primaryFace = new FontFace(family, src, descriptors);
                document.fonts.add(primaryFace);
                if (label && label !== family) {
                    try {
                        const aliasFace = new FontFace(label, src, descriptors);
                        document.fonts.add(aliasFace);
                    } catch (e) { logCatch('multilangFonts', e); }
                }
                return primaryFace;
            } catch (e) {
                logWarn('multilangFonts', '懒加载字体注册失败:', e);
                return null;
            }
        }

const CUSTOM_FONT_META_CACHE_KEY = 'aria_custom_fonts_meta_v1';

function persistCustomFontsCache() {
    if (typeof localStorage === 'undefined') return;
    try {
        const list = [];
        for (const cf of Object.values(customFonts || {})) {
            if (!cf || !cf.key || !cf.family || !cf.url) continue;
            list.push({
                key: cf.key,
                family: cf.family,
                label: cf.label || '',
                fileName: cf.fileName || '',
                size: cf.size || 0,
                url: cf.url,
            });
        }
        localStorage.setItem(CUSTOM_FONT_META_CACHE_KEY, JSON.stringify(list));
    } catch (e) { logCatch('multilangFonts', e); }
}

/**
 * 启动期同步水合已激活的自定义/本地字体元数据（0ms 注册懒加载 FontFace，
 * 避免 F5 / Ctrl+F5 强刷在 4s 空闲初始化与字体下载前短暂回退默认黑体）。
 */
function hydrateCustomFontsFromCache() {
    if (typeof localStorage === 'undefined' || typeof FontFace === 'undefined') return 0;
    let list;
    try {
        const raw = localStorage.getItem(CUSTOM_FONT_META_CACHE_KEY);
        if (!raw) return 0;
        list = JSON.parse(raw);
    } catch (e) {
        logCatch('multilangFonts', e);
        return 0;
    }
    if (!Array.isArray(list) || list.length === 0) return 0;
    const activeKeys = collectActiveFontKeys();
    if (activeKeys.size === 0) return 0;

    let hydrated = 0;
    for (const item of list) {
        if (!item || !item.key || !item.family || !item.url) continue;
        const hit = activeKeys.has(item.key)
            || activeKeys.has(item.family)
            || (item.label && activeKeys.has(item.label))
            || (item.fileName && activeKeys.has(item.fileName));
        if (!hit || customFonts[item.key]) continue;
        const lazyFace = registerLazyUrlFontFace(item.family, item.url, item.label || '', item.fileName || '');
        if (!lazyFace) continue;
        customFonts[item.key] = {
            key: item.key,
            family: item.family,
            label: item.label || '',
            fileName: item.fileName || '',
            size: item.size || 0,
            url: item.url,
            _lazyFace: lazyFace,
            _loaded: false,
            _fromDb: false,
            buffer: null,
        };
        hydrated++;
    }
    if (hydrated > 0 && typeof window !== 'undefined') {
        window.customFonts = customFonts;
    }
    return hydrated;
}

function collectActiveFontKeys() {
            const keys = new Set();
            const push = (v) => {
                if (v && v !== 'default' && v !== 'inherit') keys.add(v);
            };
            if (typeof appSettings !== 'undefined' && appSettings) {
                const iface = appSettings.interface;
                if (iface) {
                    push(iface.fontFamily);
                    if (iface.desktopLyrics) push(iface.desktopLyrics.fontFamily);
                    if (iface.advancedFonts && iface.advancedFonts.enabled && iface.advancedFonts.fonts) {
                        Object.values(iface.advancedFonts.fonts).forEach(push);
                    }
                }
                const curMode = (typeof previewEngineInstance !== 'undefined' && previewEngineInstance && previewEngineInstance.currentMode)
                    || (typeof currentViewMode !== 'undefined' ? currentViewMode : null)
                    || 'cover';
                if (appSettings.modeSettings && appSettings.modeSettings[curMode]) {
                    push(appSettings.modeSettings[curMode].fontFamily);
                }
            }
            return keys;
        }

async function ensureFontLoaded(fontKey) {
            if (!fontKey || fontKey === 'default' || fontKey === 'inherit') return false;
            const cf = customFonts[fontKey] || Object.values(customFonts).find(c =>
                c.key === fontKey || c.family === fontKey || c.label === fontKey || c.fileName === fontKey
            );
            if (!cf) return false;
            if (cf._loaded) return true;
            if (cf._loadPromise) return cf._loadPromise;
            cf._loadPromise = (async () => {
                try {
                    if (cf._lazyFace) {
                        await cf._lazyFace.load();
                        cf._loaded = true;
                        return true;
                    }
                    if (cf.buffer) {
                        const ok = await loadFontFace(cf.key, cf.family, cf.buffer, cf.label);
                        cf._loaded = ok;
                        return ok;
                    }
                    if (cf._fromDb) {
                        const rec = await getFontFromDB(cf.key);
                        if (rec && rec.buffer) {
                            const ok = await loadFontFace(cf.key, cf.family, rec.buffer, cf.label);
                            cf._loaded = ok;
                            return ok;
                        }
                    }
                } catch (e) {
                    logCatch('multilangFonts', e);
                } finally {
                    cf._loadPromise = null;
                }
                return false;
            })();
            return cf._loadPromise;
        }

function deleteFontFromDB(key) {
            return new Promise((resolve, reject) => {
                const tx = fontDB.transaction([FONT_STORE], 'readwrite');
                tx.objectStore(FONT_STORE).delete(key);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
        }

async function saveFontToBackend(fileName, base64Data) {
            try {
                const res = await fetch('/api/font/save', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    /* 后端 handle_save_font 读取 'fileName' 键；此前误传 'name' 导致
                       字体从未落盘，IndexedDB 一旦清空字体即永久丢失（英文自定义字体失效的根因） */
                    body: JSON.stringify({ fileName: fileName, data: base64Data })
                });
                return res.ok;
            } catch (e) {
                logWarn('multilangFonts', '[Font] 上传字体到本地后端失败:', e);
                return false;
            }
        }

async function deleteFontFromBackend(fileName) {
            try {
                const res = await fetch('/api/font/delete', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    /* 后端 handle_delete_font 同样读取 'fileName' 键 */
                    body: JSON.stringify({ fileName: fileName })
                });
                return res.ok;
            } catch (e) {
                logWarn('multilangFonts', '[Font] 从后端删除字体失败:', e);
                return false;
            }
        }

async function fetchBackendFonts() {
            try {
                const res = await fetch('/api/font/list');
                if (res.ok) {
                    const data = await res.json();
                    return Array.isArray(data) ? data : (data.fonts || []);
                }
            } catch (e) {
                logWarn('multilangFonts', '[Font] 获取本地字体列表失败:', e);
            }
            return [];
        }

function bufferToBase64(buffer) {
            let binary = '';
            const bytes = new Uint8Array(buffer);
            const len = bytes.byteLength;
            for (let i = 0; i < len; i++) {
                binary += String.fromCharCode(bytes[i]);
            }
            return window.btoa(binary);
        }

function base64ToBuffer(base64) {
            const binary_string = window.atob(base64);
            const len = binary_string.length;
            const bytes = new Uint8Array(len);
            for (let i = 0; i < len; i++) {
                bytes[i] = binary_string.charCodeAt(i);
            }
            return bytes.buffer;
        }

/* 加载单个字体到文档 */
/* ★ 可变字体检测（label/family/fileName 含 VF/variable）——VF 必须声明
   weight range 注册，否则停在默认字重 400：界面 900 字重全靠合成仿粗
   （synthetic bold），文本光栅化成本翻倍 → 全局掉帧 + 观感糊（用户实测
   「思源宋体-VF 显示成黑体观感 + 全页面 1% low 3~5 帧」的联合根因） */
function isVariableFontFace(label, family, fileName) {
    return /(^|[-_.\s])vf([-_.\s]|$)|variable/i.test(`${label || ''} ${family || ''} ${fileName || ''}`);
}

async function loadFontFace(key, family, buffer, label = '', descriptors = null) {
            if (!descriptors && isVariableFontFace(label, family)) {
                descriptors = { weight: '100 900' };
            }
            try {
                /* ★ descriptors：可变字体传 { weight: '100 900' } 后，CSS 的 font-weight
                   会从可变轴取真实字重——否则停在默认字重，900 只能靠浏览器仿粗 */
                const fontFace = descriptors ? new FontFace(family, buffer, descriptors) : new FontFace(family, buffer);
                await fontFace.load();
                document.fonts.add(fontFace);
                if (label && label !== family) {
                    try {
                        const lFace = descriptors ? new FontFace(label, buffer, descriptors) : new FontFace(label, buffer);
                        await lFace.load();
                        document.fonts.add(lFace);
                    } catch (e) { logCatch('multilangFonts', e); }
                }
                return true;
            } catch (e) {
                logError('multilangFonts', '字体加载失败:', e);
                return false;
            }
        }

/* 保存新字体：保存到 IndexedDB + 本地 src/font/ 磁盘 + FontFace 激活 */
async function saveCustomFont(file) {
            if (!file) return null;
            const baseName = file.name.replace(/\.[^.]+$/, '');
            const fontKey = 'custom_' + Date.now();
            const family = 'CustomFont_' + fontKey;
            const label = baseName;
            try {
                const buffer = await file.arrayBuffer();
                const ok = await loadFontFace(fontKey, family, buffer, label);
                if (!ok) {
                    showSettingsHint('字体加载失败，文件可能已损坏');
                    return null;
                }
                const b64 = bufferToBase64(buffer);
                const savedBackend = await saveFontToBackend(file.name, b64);
                const diskUrl = savedBackend ? `/src/font/${encodeURIComponent(file.name)}` : null;
                /* 后端落盘成功时 IndexedDB 只存元数据不复存二进制，避免同一大字体存两份 */
                await saveFontToDB(fontKey, family, label, savedBackend ? null : buffer, file.name, file.size);
                customFonts[fontKey] = {
                    key: fontKey,
                    family,
                    label,
                    fileName: file.name,
                    size: file.size,
                    url: diskUrl,
                    _loaded: true,
                    _fromDb: !savedBackend,
                    buffer: savedBackend ? null : buffer
                };
                if (typeof window !== 'undefined') window.customFonts = customFonts;
                persistCustomFontsCache();

                refreshFontDropdown();
                refreshAdvancedFontDropdowns();
                const dtkSavedFont = appSettings.interface && appSettings.interface.desktopLyrics && appSettings.interface.desktopLyrics.fontFamily;
                syncDesktopLyricsFont(dtkSavedFont || 'default', customFonts);
                /* ★ 重放字体应用：boot 时 applyFontFamily 先于 customFonts 注册执行，
                   resolveFontFamily 匹配不到 → CSS 变量落到键名回退分支
                   （'custom_xxx', sans-serif ≠ 注册族名 CustomFont_custom_xxx）
                   → 自定义字体设置重启后丢失（用户反馈）。注册完成后重放一次。 */
                if (typeof window !== 'undefined' && typeof window.__reapplyFontSettings === 'function') {
                    try { window.__reapplyFontSettings(); } catch (e) { logCatch('multilangFonts', e); }
                }
                /* ★ 派发确定性就绪事件：document.fonts.ready 在自定义字体开始加载
                   之前就可能已 resolve（之后的新加载不会重新触发它），依赖它做
                   「字体就绪门」的模块（如活字）会永远等不到 → 显示滞后数行。
                   此事件是字体注册完成的权威信号。 */
                try {
                    window.__ariaFontsReady = true;
                    window.dispatchEvent(new CustomEvent('aria-custom-fonts-ready'));
                } catch (e) { logCatch('multilangFonts', e); }
                renderFontManagerUI();
                showSettingsHint(`已导入并保存字体：${label}`);
                return fontKey;
            } catch (err) {
                logError('multilangFonts', '导入字体失败:', err);
                showSettingsHint('导入字体失败');
                return null;
            }
        }

/* 删除自定义字体：从 IndexedDB + 本地 src/font/ 磁盘删除，并安全重置关联模式的字体 */
async function deleteCustomFont(fontKey) {
            const cf = customFonts[fontKey];
            if (!cf) return;
            try {
                await deleteFontFromDB(fontKey);
                const fileName = cf.fileName || (cf.label + '.ttf');
                await deleteFontFromBackend(fileName);

                delete customFonts[fontKey];
                persistCustomFontsCache();

                if (appSettings.interface && appSettings.interface.fontFamily === fontKey) {
                    appSettings.interface.fontFamily = 'default';
                }
                if (appSettings.modeSettings) {
                    for (const m of Object.keys(appSettings.modeSettings)) {
                        if (appSettings.modeSettings[m] && appSettings.modeSettings[m].fontFamily === fontKey) {
                            appSettings.modeSettings[m].fontFamily = 'default';
                        }
                    }
                }
                if (appSettings.interface && appSettings.interface.advancedFonts && appSettings.interface.advancedFonts.fonts) {
                    for (const lang of Object.keys(appSettings.interface.advancedFonts.fonts)) {
                        if (appSettings.interface.advancedFonts.fonts[lang] === fontKey) {
                            appSettings.interface.advancedFonts.fonts[lang] = 'default';
                        }
                    }
                }
                saveSettings();
                applyFontFamily(appSettings.interface.fontFamily || 'default');

                if (previewEngineInstance) {
                    const curM = previewEngineInstance.currentMode || 'cover';
                    if (previewEngineInstance.modeVars && previewEngineInstance.modeVars[curM] && previewEngineInstance.modeVars[curM].fontFamily === fontKey) {
                        previewEngineInstance.setModeVar('fontFamily', 'default');
                    }
                }

                refreshFontDropdown();
                refreshAdvancedFontDropdowns();
                const dtkSavedFont = appSettings.interface && appSettings.interface.desktopLyrics && appSettings.interface.desktopLyrics.fontFamily;
                syncDesktopLyricsFont(dtkSavedFont || 'default', customFonts);
                /* ★ 重放字体应用：boot 时 applyFontFamily 先于 customFonts 注册执行，
                   resolveFontFamily 匹配不到 → CSS 变量落到键名回退分支
                   （'custom_xxx', sans-serif ≠ 注册族名 CustomFont_custom_xxx）
                   → 自定义字体设置重启后丢失（用户反馈）。注册完成后重放一次。 */
                if (typeof window !== 'undefined' && typeof window.__reapplyFontSettings === 'function') {
                    try { window.__reapplyFontSettings(); } catch (e) { logCatch('multilangFonts', e); }
                }
                /* ★ 派发确定性就绪事件：document.fonts.ready 在自定义字体开始加载
                   之前就可能已 resolve（之后的新加载不会重新触发它），依赖它做
                   「字体就绪门」的模块（如活字）会永远等不到 → 显示滞后数行。
                   此事件是字体注册完成的权威信号。 */
                try {
                    window.__ariaFontsReady = true;
                    window.dispatchEvent(new CustomEvent('aria-custom-fonts-ready'));
                } catch (e) { logCatch('multilangFonts', e); }
                renderFontManagerUI();
                showSettingsHint(`已删除字体：${cf.label}`);
            } catch (e) {
                logError('multilangFonts', '删除字体失败:', e);
                showSettingsHint('删除字体失败');
            }
        }

/* 渲染独立字体管理中心 UI */
function renderFontManagerUI() {
            const listEl = typeof document !== 'undefined' ? document.getElementById('customFontsManagerList') : null;
            if (!listEl) return;
            const fontEntries = Object.values(customFonts);
            if (fontEntries.length === 0) {
                listEl.innerHTML = `
                    <div style="grid-column: 1 / -1; padding: 24px; text-align: center; color: rgba(255,255,255,0.4); font-size: 13px; background: rgba(255,255,255,0.02); border-radius: 10px; border: 1px dashed rgba(255,255,255,0.1);">
                        暂无已安装的自定义字体，请在下方拖拽或点击上传字体文件 (.ttf / .otf / .woff / .woff2)
                    </div>
                `;
                return;
            }

            /* ★ 分类识别（用户要求：按衬线/黑体/楷体/像素等打 tag 并分组折叠）——
               关键词按 label/family/fileName 匹配，命中顺序即优先级 */
            const classifyFont = (cf) => {
                const s = `${cf.label || ''} ${cf.family || ''} ${cf.fileName || ''}`.toLowerCase();
                if (/pixel|像素|fusion|cubic|方舟|zpix|ark|bitmap/.test(s)) return 'pixel';
                if (/kai|楷|文楷|wenkai|hand|script|行书|草书/.test(s)) return 'kai';
                if (/serif|宋|song|明朝|mincho/.test(s)) return 'serif';
                if (/mono|等宽|consolas|courier/.test(s)) return 'mono';
                return 'hei';   // 黑体/无衬线为兜底组（覆盖 Sans/黑/MiSans/HarmonyOS 等大多数）
            };
            const CAT_META = {
                hei:    { label: '黑体 / 无衬线' },
                serif:  { label: '衬线 / 宋体' },
                kai:    { label: '楷体 / 手写' },
                pixel:  { label: '像素' },
                mono:   { label: '等宽' },
                other:  { label: '其他' },
            };
            let collapsed = {};
            try { collapsed = JSON.parse(localStorage.getItem('aria_fontcat_collapsed') || '{}'); } catch (e) { collapsed = {}; }

            const groups = new Map();
            fontEntries.forEach(cf => {
                const c = classifyFont(cf);
                if (!groups.has(c)) groups.set(c, []);
                groups.get(c).push(cf);
            });

            const cardHtml = (cf) => {
                const ext = (cf.fileName ? cf.fileName.split('.').pop() : 'TTF').toUpperCase();
                const sizeStr = cf.size ? (cf.size > 1024 * 1024 ? (cf.size / (1024 * 1024)).toFixed(1) + ' MB' : Math.round(cf.size / 1024) + ' KB') : '';
                const isCurrentGlobal = (appSettings.interface && appSettings.interface.fontFamily === cf.key);
                return `
                    <div class="font-card" data-font-key="${cf.key}">
                        <div class="font-card-header">
                            <div class="font-card-title" title="${esc(cf.label)}">
                                <span>${esc(cf.label)}</span>
                                <span class="font-card-badge">${ext}</span>
                            </div>
                            ${sizeStr ? `<span class="font-card-size">${sizeStr}</span>` : ''}
                        </div>
                        <div class="font-card-preview" style="font-family: '${cf.family}', sans-serif !important;">
                            歌词播放器 · 永恒记忆 Typography 123
                        </div>
                        <div class="font-card-actions">
                            <button class="font-card-btn apply-btn" data-action="apply">${isCurrentGlobal ? '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1.5px"><polyline points="20 6 9 17 4 12"/></svg> 当前全局' : '设为全局'}</button>
                            <button class="font-card-btn delete-btn" data-action="delete">删除</button>
                        </div>
                    </div>`;
            };

            let html = '';
            for (const [cat, entries] of groups) {
                const meta = CAT_META[cat] || CAT_META.other;
                const isCollapsed = !!collapsed[cat];
                html += `
                    <div class="font-cat${isCollapsed ? ' collapsed' : ''}" data-cat="${cat}">
                        <div class="font-cat-header" data-cat="${cat}">
                            <span class="font-cat-tag">${esc(meta.label)}</span>
                            <span class="font-cat-count">${entries.length}</span>
                            <svg class="font-cat-arrow${isCollapsed ? ' collapsed' : ''}" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
                        </div>
                        <div class="font-cat-body-wrap">
                            <div class="font-cat-body">
                                ${entries.map(cardHtml).join('')}
                            </div>
                        </div>
                    </div>`;
            }
            listEl.innerHTML = html;

            /* 分组折叠：header 点击切换（grid-template-rows 0fr/1fr 过渡 = 非线性
               收缩动画），状态持久化 */
            listEl.querySelectorAll('.font-cat-header').forEach(h => {
                h.addEventListener('click', () => {
                    const cat = h.dataset.cat;
                    const catEl = listEl.querySelector(`.font-cat[data-cat="${cat}"]`);
                    const arrow = h.querySelector('.font-cat-arrow');
                    const nowCollapsed = !catEl.classList.contains('collapsed');
                    catEl.classList.toggle('collapsed', nowCollapsed);
                    if (arrow) arrow.classList.toggle('collapsed', nowCollapsed);
                    collapsed[cat] = nowCollapsed;
                    try { localStorage.setItem('aria_fontcat_collapsed', JSON.stringify(collapsed)); } catch (e) { logCatch('multilangFonts', e); }
                });
            });

            listEl.querySelectorAll('.font-card').forEach(card => {
                const fontKey = card.dataset.fontKey;
                card.querySelector('[data-action="apply"]')?.addEventListener('click', () => {
                    ensureFontLoaded(fontKey);
                    setSettingValue('fontFamily', fontKey);
                    renderFontManagerUI();
                    showSettingsHint(`已应用全局字体：${customFonts[fontKey]?.label}`);
                });
                card.querySelector('[data-action="delete"]')?.addEventListener('click', () => {
                    const cf = customFonts[fontKey];
                    const doDelete = () => deleteCustomFont(fontKey);
                    if (typeof window.showGlassConfirm === 'function') {
                        window.showGlassConfirm({
                            title: '删除字体',
                            desc: `确定要删除字体 "${cf?.label}" 吗？此操作将同时从本地磁盘及各模式设置中移除。`,
                            danger: true,
                        }).then(ok => { if (ok) doDelete(); });
                    } else if (confirm(`确定要删除字体 "${cf?.label}" 吗？此操作将同时从本地磁盘及各模式设置中移除。`)) {
                        doDelete();
                    }
                });
            });
        }

/* 绑定字体上传区域拖拽与点击事件 */
function initFontUploadBindings() {
            if (typeof document === 'undefined') return;
            const dropzone = document.getElementById('fontUploadDropzone');
            const fileInput = document.getElementById('fontUploadFileInput');
            if (dropzone && fileInput) {
                if (dropzone._hasBound) return;
                dropzone._hasBound = true;
                dropzone.addEventListener('click', () => fileInput.click());
                dropzone.addEventListener('dragover', (e) => {
                    e.preventDefault();
                    dropzone.classList.add('dragover');
                });
                dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
                dropzone.addEventListener('drop', async (e) => {
                    e.preventDefault();
                    dropzone.classList.remove('dragover');
                    const files = Array.from(e.dataTransfer.files).filter(f => /\.(ttf|otf|woff|woff2)$/i.test(f.name));
                    for (const f of files) {
                        await saveCustomFont(f);
                    }
                });
                fileInput.addEventListener('change', async (e) => {
                    const files = Array.from(e.target.files);
                    for (const f of files) {
                        await saveCustomFont(f);
                    }
                    fileInput.value = '';
                });
            }
        }

/* 刷新字体下拉列表（重建下拉项）—— 遍历所有字体下拉（外观设置、界面设置、字体设置） */
function refreshFontDropdown() {
            /* ★ 选项所见即所得（用户要求）：每个选项/trigger 用对应字体渲染，
               不跟随全局设置字体。内置五类映射同 FONT_FAMILY_MAP（10-config-state），
               自定义字体用注册族名。 */
            const FONT_PREVIEW_FAMILY = {
                default:  "'Segoe UI', 'Microsoft YaHei', sans-serif",
                serif:    "'SimSun', 'Songti SC', 'STSong', serif",
                kai:      "'KaiTi', 'STKaiti', '楷体', serif",
                hei:      "'SimHei', 'Microsoft YaHei', 'STHeiti', sans-serif",
                fangsong: "'FangSong', 'STFangsong', '仿宋', serif",
                mono:     "'Consolas', 'Courier New', 'Microsoft YaHei', monospace",
            };
            const previewFamilyOf = (val) => (customFonts[val]
                ? `'${customFonts[val].family}', sans-serif`
                : FONT_PREVIEW_FAMILY[val] || 'inherit');
            if (typeof document === 'undefined') return;
            const dds = Array.from(document.querySelectorAll('.setting-dropdown[data-var="fontFamily"], .setting-dropdown[data-setting="fontFamily"], .setting-dropdown[data-var="dlFontFamily"], #dropdown-fontFamily-main, .appearance-font-dropdown'));
            const uniqueDds = Array.from(new Set(dds));
            uniqueDds.forEach(dd => {
                const isDtkDropdown = dd.getAttribute('data-var') === 'dlFontFamily';
                const isAppearanceModeDropdown = !isDtkDropdown && (dd.hasAttribute('data-var') || dd.classList.contains('appearance-font-dropdown') || Boolean(dd.closest('[data-mode-section]')));
                const parentModeSec = dd.closest('[data-mode-section]');
                const modeName = parentModeSec ? parentModeSec.dataset.modeSection : null;

                /* 获取当前配置值，统一经 normalizeFontKey 归一化 */
                let rawVal = 'default';
                if (isDtkDropdown) {
                    rawVal = appSettings.interface && appSettings.interface.desktopLyrics && appSettings.interface.desktopLyrics.fontFamily;
                } else if (isAppearanceModeDropdown && modeName && appSettings.modeSettings && appSettings.modeSettings[modeName]) {
                    rawVal = appSettings.modeSettings[modeName].fontFamily;
                } else if (isAppearanceModeDropdown && previewEngineInstance && previewEngineInstance.modeVars) {
                    const curM = previewEngineInstance.currentMode || currentViewMode || 'cover';
                    rawVal = previewEngineInstance.modeVars[curM] && previewEngineInstance.modeVars[curM].fontFamily;
                } else {
                    rawVal = appSettings.interface && appSettings.interface.fontFamily;
                }
                const currentVal = normalizeFontKey(rawVal);

                const defaultLabel = (isAppearanceModeDropdown || isDtkDropdown)
                    ? (isDtkDropdown ? '默认（跟随全局字体）' : '跟随字体设置')
                    : '默认';
                const allOpts = [
                    { value: 'default', label: defaultLabel },
                    { value: 'serif', label: '宋体' },
                    { value: 'kai', label: '楷体' },
                    { value: 'hei', label: '黑体' },
                    { value: 'fangsong', label: '仿宋' },
                    { value: 'mono', label: '等宽字体' },
                ];
                Object.values(customFonts).forEach(cf => {
                    const isVf = isVariableFontFace(cf.label, cf.family, cf.fileName);
                    const vfSuffix = (globalThis.AriaI18n && globalThis.AriaI18n.getLanguage() === 'en-US') ? ' (Variable)' : '（可变字体）';
                    allOpts.push({ value: cf.key, label: isVf ? `${cf.label}${vfSuffix}` : cf.label, vf: isVf });
                });

                const advEnabled = Boolean(appSettings.interface && appSettings.interface.advancedFonts && appSettings.interface.advancedFonts.enabled);

                const applySelection = (fontVal) => {
                    ensureFontLoaded(fontVal);
                    if (isDtkDropdown) {
                        if (!appSettings.interface) appSettings.interface = {};
                        if (!appSettings.interface.desktopLyrics) appSettings.interface.desktopLyrics = {};
                        appSettings.interface.desktopLyrics.fontFamily = fontVal;
                        try {
                            syncDesktopLyricsFont(fontVal, customFonts);
                            saveSettings();
                        } catch (e) { logCatch('fonts', e); }
                    } else if (isAppearanceModeDropdown) {
                        const targetMode = modeName || (previewEngineInstance && previewEngineInstance.currentMode) || currentViewMode || 'cover';
                        if (!appSettings.modeSettings) appSettings.modeSettings = {};
                        if (!appSettings.modeSettings[targetMode]) appSettings.modeSettings[targetMode] = {};
                        appSettings.modeSettings[targetMode].fontFamily = fontVal;
                        if (previewEngineInstance) previewEngineInstance.setModeVar('fontFamily', fontVal);
                        if (currentViewMode === targetMode) applyModeFontFamily(fontVal);
                        saveSettings();
                        syncModeOverrideBadges(targetMode);
                    } else {
                        setSettingValue('fontFamily', fontVal);
                    }
                };

                mountDropdown(dd, allOpts, currentVal, {
                    placeholder: defaultLabel,
                    decorateItem: (opt, item) => {
                        item.style.fontFamily = previewFamilyOf(opt.value);
                    },
                    decorateTrigger: (opt, trigger) => {
                        const active = opt || allOpts[0];
                        trigger.removeAttribute('title');
                        trigger.removeAttribute('data-tooltip');
                        if (active && active.vf) {
                            trigger.setAttribute('data-tooltip', `${active.label}（可变字体：全屏大字渲染开销较高，低端设备建议换用静态字重版本）`);
                        } else if (!isAppearanceModeDropdown && !isDtkDropdown && advEnabled) {
                            trigger.setAttribute('data-tooltip', '已开启多语言字体匹配：全局字体作为未配置语言的回退字体');
                        }
                        trigger.style.fontFamily = previewFamilyOf(active ? active.value : 'default');
                    },
                    onSelect: (opt) => applySelection(opt.value),
                });
            });
        }
if (typeof window !== 'undefined') window.__ariaRefreshFontDropdown = refreshFontDropdown;

/* 初始化自定义字体：元数据先行 + URL 懒注册，仅对当前正在使用的字体主动拉取
   ★ 性能修复：旧实现启动时把 src/font/ 下 ~120MB 全部 fetch → ArrayBuffer → FontFace.load
     并双份写入 IndexedDB 与 JS 堆（customFonts[k].buffer）。现在：
     1) 本地磁盘字体用 new FontFace(family, url(...)) 注册到 document.fonts 但不主动 .load()，
        浏览器只在字体真被渲染时按需拉取，启动期 0 字节下载、0 堆内存常驻；
     2) 旧版写进 IndexedDB 的磁盘字体大 buffer 自动瘦身为仅存元数据，保留用户原 key/family；
     3) 仅当前激活的全局/模式/桌面歌词/多语言字体立刻 ensureFontLoaded()。 */
async function initCustomFonts() {
            try {
                /* 1) 并行拉取后端本地字体元数据（~1KB JSON）与打开 IndexedDB */
                const [backendFonts] = await Promise.all([
                    fetchBackendFonts().catch((e) => {
                        logWarn('multilangFonts', '[Font] 同步本地字体后端失败:', e);
                        return [];
                    }),
                    openFontDB(),
                ]);

                const backendByFile = new Map();
                const backendByLabel = new Map();
                for (const bf of backendFonts) {
                    const fName = bf.fileName || bf.name || '';
                    const baseName = (bf.name || fName).replace(/\.[^.]+$/, '');
                    if (fName) backendByFile.set(fName, { bf, fName, baseName });
                    if (baseName) backendByLabel.set(baseName, { bf, fName, baseName });
                }

                const activeKeys = collectActiveFontKeys();
                const slimTasks = [];

                /* 2) 扫描 IndexedDB：命盘字体转 URL 懒注册并瘦身；纯 IDB 字体保留按需加载 */
                const dbFonts = await getAllFontsFromDB();
                for (const f of dbFonts) {
                    const fName = f.fileName || (f.label + '.ttf');
                    const matched = backendByFile.get(fName) || backendByLabel.get(f.label);
                    if (matched && matched.bf && matched.bf.url) {
                        const existing = customFonts[f.key];
                        if (!existing || existing.url !== matched.bf.url || !existing._lazyFace) {
                            const lazyFace = registerLazyUrlFontFace(f.family, matched.bf.url, f.label, matched.fName);
                            customFonts[f.key] = {
                                key: f.key,
                                family: f.family,
                                label: f.label,
                                fileName: matched.fName,
                                size: matched.bf.size || f.size || 0,
                                url: matched.bf.url,
                                _lazyFace: lazyFace,
                                _loaded: false,
                                _fromDb: false,
                                buffer: null,
                            };
                        }
                        /* 历史遗留：若旧版把整份磁盘字体 buffer 写进了 IDB，后台清掉二进制，下次启动免读百兆 */
                        if (f.buffer) {
                            slimTasks.push(
                                saveFontToDB(f.key, f.family, f.label, null, matched.fName, matched.bf.size || f.size || 0)
                                    .catch((e) => logCatch('multilangFonts', e))
                            );
                        }
                    } else if (f.buffer) {
                        /* 纯 IDB 字体（如 309-jizura-fontpack 导入或无后端落盘的上传字体） */
                        const isCanonicalFamily = typeof f.family === 'string' && !f.family.startsWith('CustomFont_');
                        const needNow = isCanonicalFamily || activeKeys.has(f.key) || activeKeys.has(f.family) || activeKeys.has(f.label);
                        let loaded = false;
                        if (needNow) {
                            loaded = await loadFontFace(f.key, f.family, f.buffer, f.label);
                        }
                        customFonts[f.key] = {
                            key: f.key,
                            family: f.family,
                            label: f.label,
                            fileName: fName,
                            size: f.size || (f.buffer ? f.buffer.byteLength : 0),
                            url: null,
                            _lazyFace: null,
                            _loaded: loaded,
                            _fromDb: true,
                            buffer: null,
                        };
                    }
                }

                /* 3) 后端本地 src/font/ 新增磁盘字体：确定性 key + URL 懒注册，不复制进 IDB */
                for (const bf of backendFonts) {
                    const fName = bf.fileName || bf.name || '';
                    const baseName = (bf.name || fName).replace(/\.[^.]+$/, '');
                    const alreadyExists = Object.values(customFonts).some(c => c.fileName === fName || c.label === baseName);
                    if (alreadyExists) continue;
                    if (bf.url) {
                        const fontKey = stableDiskFontKey(fName || baseName);
                        const family = 'CustomFont_' + fontKey;
                        const lazyFace = registerLazyUrlFontFace(family, bf.url, baseName, fName);
                        if (lazyFace) {
                            customFonts[fontKey] = {
                                key: fontKey,
                                family,
                                label: baseName,
                                fileName: fName,
                                size: bf.size || 0,
                                url: bf.url,
                                _lazyFace: lazyFace,
                                _loaded: false,
                                _fromDb: false,
                                buffer: null,
                            };
                        }
                    } else if (bf.data) {
                        const buffer = base64ToBuffer(bf.data);
                        const fontKey = stableDiskFontKey(fName || baseName);
                        const family = 'CustomFont_' + fontKey;
                        const isVF = isVariableFontFace(baseName, family, fName);
                        const ok = await loadFontFace(fontKey, family, buffer, baseName, isVF ? { weight: '100 900' } : null);
                        if (ok) {
                            customFonts[fontKey] = {
                                key: fontKey,
                                family,
                                label: baseName,
                                fileName: fName,
                                size: bf.size || buffer.byteLength,
                                url: null,
                                _lazyFace: null,
                                _loaded: true,
                                _fromDb: true,
                                buffer: null,
                            };
                            await saveFontToDB(fontKey, family, baseName, buffer, fName, bf.size);
                        }
                    }
                }

                if (typeof window !== 'undefined') window.customFonts = customFonts;
                persistCustomFontsCache();

                /* 3.5) 首次启动自动检测字体拓展包：若检测到 思源宋体-VF.ttf 且全局字体仍为默认，自动设为全局默认字体 */
                let autoSelectedFirstLaunchFontKey = null;
                const isFirstLaunch = typeof Aria !== 'undefined' && !!Aria.__isFirstLaunch;
                let firstFontInitDone = false;
                try { firstFontInitDone = Boolean(localStorage.getItem('aria_first_font_init_done')); } catch (e) { logCatch('multilangFonts', e); }
                if (isFirstLaunch && !firstFontInitDone) {
                    try { localStorage.setItem('aria_first_font_init_done', '1'); } catch (e) { logCatch('multilangFonts', e); }
                    Aria.__isFirstLaunch = false;
                    const curGlobalFont = (appSettings.interface && appSettings.interface.fontFamily) || 'default';
                    if (curGlobalFont === 'default') {
                        const notoSerifVf = Object.values(customFonts).find((c) => {
                            const fn = String((c && c.fileName) || '').trim().toLowerCase();
                            const lb = String((c && c.label) || '').trim().toLowerCase();
                            return fn === '思源宋体-vf.ttf' || lb === '思源宋体-vf';
                        });
                        if (notoSerifVf) {
                            if (!appSettings.interface) appSettings.interface = {};
                            appSettings.interface.fontFamily = notoSerifVf.key;
                            activeKeys.add(notoSerifVf.key);
                            autoSelectedFirstLaunchFontKey = notoSerifVf.key;
                            logInfo('multilangFonts', `检测到字体拓展包（${notoSerifVf.fileName || notoSerifVf.label}），首次启动自动设为默认字体`);
                            try { saveSettings(); } catch (e) { logCatch('multilangFonts', e); }
                        }
                    }
                }

                /* ★ 注册完懒加载 FontFace 立刻同步写回 --app-font-family 与下拉框（display:swap），
                   不等 25MB 字体下载完才替换兜底黑体 */
                if (autoSelectedFirstLaunchFontKey) {
                    applyFontFamily(autoSelectedFirstLaunchFontKey);
                }
                refreshFontDropdown();
                refreshAdvancedFontDropdowns();
                const dtkSavedFont = appSettings.interface && appSettings.interface.desktopLyrics && appSettings.interface.desktopLyrics.fontFamily;
                syncDesktopLyricsFont(dtkSavedFont || 'default', customFonts);
                if (typeof window !== 'undefined' && typeof window.__reapplyFontSettings === 'function') {
                    try { window.__reapplyFontSettings(); } catch (e) { logCatch('multilangFonts', e); }
                }
                const curModeEarly = (previewEngineInstance && previewEngineInstance.currentMode) || currentViewMode || 'cover';
                const modeFontEarly = (appSettings.modeSettings && appSettings.modeSettings[curModeEarly] && appSettings.modeSettings[curModeEarly].fontFamily);
                const globalFontEarly = appSettings.interface && appSettings.interface.fontFamily;
                applyModeFontFamily(modeFontEarly);
                if (previewEngineInstance) {
                    previewEngineInstance.setModeVar('fontFamily', modeFontEarly || globalFontEarly || 'default');
                }

                /* 4) 仅对当前激活字体立即 .load()，其余字体留给浏览器按需拉取 */
                if (activeKeys.size > 0) {
                    await Promise.all(Array.from(activeKeys).map((k) => ensureFontLoaded(k)));
                }
                if (slimTasks.length > 0) {
                    Promise.all(slimTasks).catch((e) => logCatch('multilangFonts', e));
                }

                /* ★ 派发确定性就绪事件：document.fonts.ready 在自定义字体开始加载
                   之前就可能已 resolve（之后的新加载不会重新触发它），依赖它做
                   「字体就绪门」的模块（如活字）会永远等不到 → 显示滞后数行。
                   此事件是字体注册完成的权威信号。 */
                try {
                    window.__ariaFontsReady = true;
                    window.dispatchEvent(new CustomEvent('aria-custom-fonts-ready'));
                } catch (e) { logCatch('multilangFonts', e); }
                renderFontManagerUI();
                initFontUploadBindings();

                /* 字体二进制加载完毕后同步视觉引擎 / 预览引擎 */
                const curMode = (previewEngineInstance && previewEngineInstance.currentMode) || currentViewMode || 'cover';
                const modeFont = (appSettings.modeSettings && appSettings.modeSettings[curMode] && appSettings.modeSettings[curMode].fontFamily);
                const globalFont = appSettings.interface && appSettings.interface.fontFamily;
                if (typeof window !== 'undefined' && typeof window.__reapplyFontSettings === 'function') {
                    try { window.__reapplyFontSettings(); } catch (e) { logCatch('multilangFonts', e); }
                }
                /* ★ 重放也走作用域版本：自定义字体注册完成后要刷的是"当前模式该怎么显示"，
                   而不是去改写全局根变量（那会让设置页字体被模式字体带跑）。 */
                applyModeFontFamily(modeFont);
                if (previewEngineInstance) {
                    previewEngineInstance.setModeVar('fontFamily', modeFont || globalFont || 'default');
                }
            } catch (e) {
                logError('multilangFonts', '加载自定义字体失败:', e);
            }
        }

export { applyAdvancedFonts, base64ToBuffer, bufferToBase64, buildAdvancedFontUI, deleteCustomFont, deleteFontFromBackend, deleteFontFromDB, detectLineLang, ensureFontLoaded, fetchBackendFonts, getAllFontOptions, getAllFontsFromDB, getFontFromDB, getFontLabel, getPreviewFontFamily, hydrateCustomFontsFromCache, initAdvFontDropdown, initCustomFonts, initFontUploadBindings, loadFontFace, markRenderedLineLangs, openFontDB, refreshAdvancedFontDropdowns, refreshFontDropdown, removeAdvancedFontFaces, renderFontManagerUI, saveCustomFont, saveFontToBackend, saveFontToDB, stableDiskFontKey };
