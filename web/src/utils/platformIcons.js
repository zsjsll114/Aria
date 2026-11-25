/* ============================================================
 * utils/platformIcons.js — 音乐平台品牌内联 SVG 图标（唯一事实源）
 *
 * 用于音源切换胶囊（搜索 / 榜单 / 每日推荐 / 自建收藏 / 自建设置）零延迟内联渲染，
 * 复用 web/src/img/{QQ,Kugou,Netease,Kuwo}MusicIcon.svg 的官方矢量轮廓。
 * 图标节点声明 aria-hidden="true" 且无文本节点，保证 button.textContent 不变。
 * ============================================================ */
import { esc } from './formatters.js';

const SVG_QQ = '<svg class="aria-src-ico" viewBox="0 0 1024 1024" width="15" height="15" aria-hidden="true"><path d="M35.84 529.92c0 263.68 215.04 478.72 478.72 478.72 263.68 0 478.72-215.04 478.72-478.72 0-263.68-212.48-478.72-478.72-478.72-263.68 0-478.72 215.04-478.72 478.72z" fill="#F8C913"/><path d="M660.48 10.24c-17.92 20.48-56.32 38.4-107.52 51.2C465.92 81.92 448 87.04 422.4 102.4c-15.36 7.68-33.28 20.48-43.52 30.72-20.48 17.92-35.84 51.2-30.72 61.44 2.56 5.12 51.2 74.24 110.08 158.72 58.88 81.92 115.2 163.84 128 181.76 12.8 17.92 20.48 33.28 20.48 33.28 0 2.56-10.24 0-20.48-2.56-40.96-12.8-112.64 0-163.84 25.6-38.4 20.48-81.92 64-99.84 99.84-20.48 40.96-23.04 97.28-7.68 135.68 15.36 40.96 48.64 74.24 92.16 97.28 33.28 17.92 40.96 17.92 84.48 20.48 35.84 2.56 56.32 0 76.8-5.12 94.72-28.16 163.84-102.4 168.96-189.44 2.56-48.64-2.56-64-66.56-176.64-99.84-174.08-189.44-332.8-189.44-335.36 0 0 17.92-2.56 40.96-5.12 66.56-2.56 120.32-35.84 148.48-89.6 12.8-23.04 12.8-30.72 12.8-79.36 0-30.72-2.56-58.88-5.12-61.44-2.56-7.68-5.12-5.12-17.92 7.68z" fill="#02B053"/></svg>';
const SVG_KUGOU = '<svg class="aria-src-ico" viewBox="0 0 1024 1024" width="15" height="15" aria-hidden="true"><path d="M510.816 990.112C247.456 990.112 32 774.656 32 511.36 32 247.968 247.456 32.512 510.816 32.512c263.328 0 478.784 215.456 478.784 478.816 0 265.728-215.456 478.784-478.784 478.784z" fill="#2F94FD"/><path d="M343.232 286.272h119.68v155.616l150.848-155.616h167.552s-205.856 191.52-215.456 201.12c-9.568 9.568-14.368 26.336-2.4 45.472 14.4 19.168 179.552 210.688 179.552 210.688l-150.816-2.4-150.816-179.552-14.368 181.952-124.48 2.368 40.704-459.648z" fill="#FFFFFF"/></svg>';
const SVG_NETEASE = '<svg class="aria-src-ico" viewBox="0 0 1024 1024" width="15" height="15" aria-hidden="true"><circle cx="512" cy="512" r="420" fill="#FFFFFF"/><path d="M512 62c248.55 0 450 201.45 450 450 0 248.52-201.45 450-450 450-248.52 0-450-201.48-450-450C62 263.42 263.48 62 512 62z m76.95 162.72c-48.6 16.08-71.94 61.35-57.99 112.8l5.01 18.93c-10.5 2.28-20.82 5.34-30.87 9.21-47.49 18.3-85.17 58.89-98.34 105.96a144.09 144.09 0 0 0-4.77 51.6 129.3 129.3 0 0 0 53.94 94.29 113.91 113.91 0 0 0 96.81 16.5 113.4 113.4 0 0 0 59.7-39.9c23.19-30.27 30.09-70.08 19.5-112.05-3.9-15.3-8.76-32.22-13.5-48.66l-5.04-17.79c20.1 5.04 38.61 15.03 53.85 29.1 52.5 49.02 62.61 133.47 23.52 196.44-34.32 55.32-101.19 91.02-170.31 91.02a211.65 211.65 0 0 1-211.44-211.38c0-27.18 5.34-54.09 15.78-79.17a207.81 207.81 0 0 1 39.24-61.5 209.73 209.73 0 0 1 76.32-52.89A29.73 29.73 0 0 0 418.31 272a280.8 280.8 0 0 0-24.09 11.07 271.41 271.41 0 0 0-93.75 81.03 268.65 268.65 0 0 0-50.91 156.69c0 149.34 121.5 270.84 270.9 270.84 89.25 0 175.92-46.74 220.83-119.13 54.66-88.02 40.53-202.11-33.48-271.26-30.3-28.32-69.72-44.88-111.36-48.54-2.16-8.4-5.52-21.18-8.1-30.78-1.95-7.11-2.91-15.15-0.81-22.32a29.82 29.82 0 0 1 36-20.1c4.14 1.11 8.07 3.06 11.49 5.67 3.6 2.7 6.42 6.21 9.72 9.27a29.76 29.76 0 0 0 46.74-35.31l-0.6-0.99a61.23 61.23 0 0 0-13.5-15.42 94.2 94.2 0 0 0-50.04-21.93 90.12 90.12 0 0 0-38.4 3.96z m-37.71 189.3c3.15 11.64 6.6 23.76 10.08 35.79 4.62 16.2 9.27 32.28 12.96 46.8 4.29 17.04 6.21 41.43-9.06 61.38a53.49 53.49 0 0 1-28.35 18.69 54.81 54.81 0 0 1-47.01-8.01 69.3 69.3 0 0 1-28.62-50.58 84 84 0 0 1 2.76-30.39c8.25-29.4 32.16-54.87 62.46-66.57 8.13-3.15 16.44-5.49 24.78-7.11z" fill="#DD001B"/></svg>';
const SVG_KUWO = '<svg class="aria-src-ico" viewBox="0 0 1024 1024" width="15" height="15" aria-hidden="true"><circle cx="512" cy="512" r="450" fill="#FA7A33"/><path d="M376 292h88v176l158-176h118L566 478l184 254H628L498 542l-34 38v152h-88V292z" fill="#FFFFFF"/></svg>';
const SVG_LOCAL = '<svg class="aria-src-ico aria-src-ico-local" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>';

/** @type {Record<string, string>} */
const ICON_MAP = {
    qq: SVG_QQ,
    tencent: SVG_QQ,
    kugou: SVG_KUGOU,
    netease: SVG_NETEASE,
    kuwo: SVG_KUWO,
    local: SVG_LOCAL,
};

/** @type {Record<string, string>} */
const SOURCE_TITLE_MAP = {
    qq: 'QQ音乐',
    tencent: 'QQ音乐',
    kugou: '酷狗',
    netease: '网易云',
    kuwo: '酷我',
    local: '本地',
};

/**
 * 从字符串或歌曲对象推断归一化音源 key（qq/tencent/kugou/netease/kuwo/local）。
 * @param {any} songOrSource
 * @param {string} [fallbackSource]
 * @returns {string}
 */
export function resolveSongSource(songOrSource, fallbackSource = '') {
    if (songOrSource == null) {
        const fb = String(fallbackSource || '').trim().toLowerCase();
        return ICON_MAP[fb] ? fb : '';
    }
    if (typeof songOrSource === 'string') {
        const raw = songOrSource.trim().toLowerCase();
        if (ICON_MAP[raw]) return raw;
        const m = /^(qq|tencent|kugou|netease|kuwo|local):/i.exec(raw);
        if (m && m[1]) return m[1].toLowerCase();
        const fb = String(fallbackSource || '').trim().toLowerCase();
        return ICON_MAP[fb] ? fb : '';
    }
    if (typeof songOrSource === 'object') {
        const direct = String(songOrSource.source || songOrSource.src || songOrSource.platform || '').trim().toLowerCase();
        if (ICON_MAP[direct]) return direct;
        const keyStr = String(songOrSource.key || '').trim().toLowerCase();
        const km = /^(qq|tencent|kugou|netease|kuwo|local):/i.exec(keyStr);
        if (km && km[1]) return km[1].toLowerCase();
        if (songOrSource.isLocal === true || songOrSource.local === true || songOrSource.folder
            || /\/local_music\//i.test(String(songOrSource.url || songOrSource.audioUrl || ''))) {
            return 'local';
        }
        if (songOrSource.hash) return 'kugou';
        if (songOrSource.mid || songOrSource.songmid) return 'tencent';
        const fb = String(fallbackSource || '').trim().toLowerCase();
        if (ICON_MAP[fb]) return fb;
    }
    return '';
}

/**
 * 返回指定音乐平台的品牌内联 SVG HTML（未知平台返回空串）。
 * @param {string} source
 * @returns {string}
 */
export function platformIconSvg(source) {
    return ICON_MAP[String(source || '').toLowerCase()] || '';
}

/**
 * 返回适合歌曲列表 / 队列行内展示的紧凑平台来源图标 HTML。
 * @param {any} songOrSource
 * @param {number} [size]
 * @param {string} [fallbackSource]
 * @returns {string}
 */
export function songSourceIconHtml(songOrSource, size = 13, fallbackSource = '') {
    const key = resolveSongSource(songOrSource, fallbackSource);
    const svgRaw = ICON_MAP[key];
    if (!svgRaw) return '';
    const px = Number.isFinite(Number(size)) && Number(size) > 0 ? Math.round(Number(size)) : 13;
    const svg = svgRaw.replace('width="15" height="15"', `width="${px}" height="${px}"`);
    const title = SOURCE_TITLE_MAP[key] || '';
    return `<span class="aria-src-badge" data-src="${esc(key)}" title="${esc(title)}" aria-hidden="true">${svg}</span>`;
}

/**
 * 生成带平台品牌图标的分段标签内部 HTML（文本走 esc 转义）。
 * @param {string} source
 * @param {string} label
 * @returns {string}
 */
export function sourceTabInnerHtml(source, label) {
    const ico = platformIconSvg(source);
    return `${ico}<span class="aria-src-lbl">${esc(label || '')}</span>`;
}

/**
 * 为指定容器内的音源切换按钮注入平台图标（幂等，跳过已有 .aria-src-ico 的按钮）。
 * @param {ParentNode|null} [root]
 */
export function hydrateSourceToggleIcons(root = typeof document !== 'undefined' ? document : null) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    root.querySelectorAll('.source-btn[data-source], .source-btn[data-rsrc], .source-btn[data-fsrc], .source-btn[data-daily]').forEach((btn) => {
        if (btn.querySelector('.aria-src-ico')) return;
        const src = btn.getAttribute('data-source')
            || btn.getAttribute('data-rsrc')
            || btn.getAttribute('data-fsrc')
            || btn.getAttribute('data-daily')
            || '';
        if (!platformIconSvg(src)) return;
        const label = (btn.textContent || '').trim();
        btn.innerHTML = sourceTabInnerHtml(src, label);
    });
}
