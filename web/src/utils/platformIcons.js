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
const SVG_BODIAN = '<img class="aria-src-ico aria-src-ico-img" src="src/img/BodianMusicIcon.jpg" width="15" height="15" alt="" aria-hidden="true" draggable="false" style="border-radius:22%;object-fit:cover;display:inline-block;vertical-align:middle;" />';
const SVG_YTMUSIC = '<svg class="aria-src-ico" viewBox="0 0 176 176" width="15" height="15" aria-hidden="true"><circle cx="88" cy="88" r="88" fill="#FF0000"/><path fill="#FFFFFF" d="M88 46c23.1 0 42 18.8 42 42s-18.8 42-42 42-42-18.8-42-42 18.9-42 42-42m0-4c-25.4 0-46 20.6-46 46s20.6 46 46 46 46-20.6 46-46-20.6-46-46-46"/><path fill="#FFFFFF" d="m72 111 39-24-39-22z"/></svg>';
const SVG_SPOTIFY = '<svg class="aria-src-ico" viewBox="0 0 226.733 226.733" width="15" height="15" aria-hidden="true"><path fill="#1ED760" d="M1345.62 945.281c-269.94 160.309-715.202 175.049-972.893 96.839-41.383-12.56-85.145 10.81-97.68 52.18-12.543 41.41 10.793 85.14 52.207 97.72 295.812 89.79 787.556 72.45 1098.316-112.02 37.22-22.1 49.43-70.17 27.37-107.328-22.08-37.219-70.19-49.488-107.32-27.391m-8.84-237.441c-18.94-30.731-59.12-40.371-89.81-21.5-225.05 138.336-568.216 178.41-834.466 97.59-34.527-10.434-70.996 9.035-81.484 43.496-10.403 34.527 9.074 70.929 43.539 81.429 304.152 92.295 682.261 47.59 940.741-111.253 30.69-18.903 40.35-59.102 21.48-89.762m-102.47-228.031c-15.05-24.68-47.18-32.411-71.77-17.368-196.653 120.188-444.173 147.329-735.673 80.75-28.09-6.441-56.086 11.161-62.492 39.25-6.434 28.079 11.102 56.079 39.254 62.489 318.996 72.925 592.633 41.539 813.361-93.34 24.61-15.031 32.36-47.18 17.32-71.781M850.254 1687.68c-462.496 0-837.434-374.93-837.434-837.418 0-462.543 374.938-837.442 837.434-837.442 462.506 0 837.426 374.899 837.426 837.442 0 462.488-374.92 837.418-837.426 837.418" transform="matrix(.13333 0 0 -.13333 0 226.733)"/></svg>';
const SVG_QISHUI = '<img class="aria-src-ico aria-src-ico-img" src="src/img/QishuiMusicIcon.jpg" width="15" height="15" alt="" aria-hidden="true" draggable="false" style="border-radius:22%;object-fit:cover;display:inline-block;vertical-align:middle;" />';
const SVG_APPLE = '<svg class="aria-src-ico" viewBox="0 0 512 512" width="15" height="15" aria-hidden="true"><defs><linearGradient id="aria-ico-apple-g" x1="256" x2="256" y1="2.978" y2="501.959" gradientTransform="matrix(1 0 0 -1 0 513)" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fa233b"/><stop offset="1" stop-color="#fb5c74"/></linearGradient></defs><path fill="url(#aria-ico-apple-g)" fill-rule="evenodd" clip-rule="evenodd" d="M512 160.2v-18.3c0-5.1-.1-10.3-.2-15.4-.3-11.2-1-22.5-3-33.6-2-11.3-5.3-21.7-10.5-32-5.1-10.1-11.8-19.2-19.8-27.2S461.3 19 451.3 13.9c-10.2-5.2-20.7-8.5-32-10.5-11.1-2-22.4-2.7-33.6-3-5.1-.1-10.3-.2-15.4-.2H141.9c-5.1 0-10.3.1-15.4.2-11.2.3-22.5 1-33.6 3-11.3 2-21.7 5.3-32 10.5C50.8 19 41.6 25.7 33.7 33.7s-14.8 17-19.9 27.1C8.5 71 5.2 81.5 3.2 92.8c-2 11.1-2.7 22.4-3 33.6-.1 5.1-.2 10.3-.2 15.4v228.3c0 5.1.1 10.3.2 15.4.3 11.2 1 22.5 3 33.6 2 11.3 5.3 21.7 10.5 32 5.1 10.1 11.8 19.2 19.8 27.2s17.2 14.7 27.2 19.8c10.2 5.2 20.7 8.5 32 10.5 11.1 2 22.4 2.7 33.6 3 5.1.1 10.3.2 15.4.2H370c5.1 0 10.3-.1 15.4-.2 11.2-.3 22.5-1 33.6-3 11.3-2 21.7-5.3 32-10.5 10.1-5.1 19.3-11.8 27.2-19.8s14.7-17.2 19.8-27.2c5.2-10.2 8.5-20.7 10.5-32 2-11.1 2.7-22.4 3-33.6.1-5.1.2-10.3.2-15.4v-18.3z"/><path fill="#FFFFFF" fill-rule="evenodd" clip-rule="evenodd" d="M362 78.2c-1.2.1-12.2 2.1-13.6 2.3l-152.2 30.7h-.1c-4 .8-7.1 2.2-9.5 4.3-2.9 2.4-4.5 5.9-5.1 9.9-.1.9-.3 2.6-.3 5.1V321c0 4.5-.4 8.8-3.4 12.5s-6.7 4.8-11.1 5.7c-3.3.7-6.6 1.3-9.9 2-12.6 2.5-20.8 4.3-28.2 7.1-7.1 2.7-12.4 6.2-16.6 10.7-8.4 8.8-11.8 20.7-10.6 31.8 1 9.5 5.3 18.6 12.6 25.3 5 4.6 11.2 8 18.5 9.5 7.6 1.5 15.7 1 27.5-1.4 6.3-1.3 12.2-3.2 17.8-6.6 5.5-3.3 10.3-7.6 14-13 3.7-5.3 6.1-11.3 7.5-17.6 1.4-6.5 1.7-12.4 1.7-18.9v-165c0-8.8 2.5-11.2 9.6-12.9 0 0 126.5-25.5 132.4-26.7 8.2-1.6 12.1.8 12.1 9.4v112.8c0 4.5 0 9-3.1 12.7-3 3.7-6.7 4.8-11.1 5.7-3.3.7-6.6 1.3-9.9 2-12.6 2.5-20.8 4.3-28.2 7.1-7.1 2.7-12.4 6.2-16.6 10.7-8.4 8.8-12.1 20.7-10.9 31.8 1 9.5 5.6 18.6 12.9 25.3 5 4.6 11.2 7.9 18.5 9.4 7.6 1.5 15.7 1 27.5-1.4 6.3-1.3 12.2-3.2 17.8-6.5 5.5-3.3 10.3-7.6 14-13 3.7-5.3 6.1-11.3 7.5-17.6 1.4-6.5 1.4-12.4 1.4-18.9V91.7c-.1-8.8-4.7-14.2-12.9-13.5"/></svg>';
const SVG_FEINIU = '<img class="aria-src-ico aria-src-ico-img" src="src/img/FeiniuMusicIcon.jpg" width="15" height="15" alt="" aria-hidden="true" draggable="false" style="border-radius:22%;object-fit:cover;display:inline-block;vertical-align:middle;" />';
const SVG_LX = '<img class="aria-src-ico aria-src-ico-img" src="src/img/LxMusicIcon.png" width="15" height="15" alt="" aria-hidden="true" draggable="false" style="border-radius:22%;object-fit:cover;display:inline-block;vertical-align:middle;" />';
const SVG_NAVIDROME = '<svg class="aria-src-ico" viewBox="0 0 256 256" width="15" height="15" aria-hidden="true"><circle cx="128" cy="128" r="122.8" fill="#0084ff" stroke="#ffffff" stroke-width="10.4"/><circle cx="128" cy="128" r="43.7" fill="#000000" stroke="#ffffff" stroke-width="10"/><path fill="none" stroke="#ffffff" stroke-width="10" stroke-linecap="round" d="M201.8 128c0 40.7-33 73.8-73.8 73.8M54.2 128c0-40.7 33-73.8 73.8-73.8"/><path fill="none" stroke="#ffffff" stroke-width="10" stroke-linecap="round" d="M224.9 128c0 1.2 0 2.5-.1 3.7m-2.2 17.6c-9.7 43.3-48.4 75.6-94.6 75.6M31.1 128c0-1.1 0-2.2.1-3.3m1.8-16c9-44.2 48.1-77.6 95-77.6"/><circle cx="128" cy="128" r="9" fill="#000000" stroke="#ffffff" stroke-width="10"/></svg>';

/** @type {Record<string, string>} */
const ICON_MAP = {
    qq: SVG_QQ,
    tencent: SVG_QQ,
    kugou: SVG_KUGOU,
    netease: SVG_NETEASE,
    kuwo: SVG_KUWO,
    local: SVG_LOCAL,
    bodian: SVG_BODIAN,
    ytmusic: SVG_YTMUSIC,
    spotify: SVG_SPOTIFY,
    qishui: SVG_QISHUI,
    apple: SVG_APPLE,
    feiniu: SVG_FEINIU,
    lx: SVG_LX,
    navidrome: SVG_NAVIDROME,
};

/** @type {Record<string, string>} */
const SOURCE_TITLE_MAP = {
    qq: 'QQ音乐',
    tencent: 'QQ音乐',
    kugou: '酷狗',
    netease: '网易云',
    kuwo: '酷我',
    local: '本地',
    bodian: '波点音乐',
    ytmusic: 'YouTube Music',
    spotify: 'Spotify',
    qishui: '汽水音乐',
    apple: 'Apple Music',
    feiniu: '飞牛音乐',
    lx: '洛雪音源',
    navidrome: 'Navidrome',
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
        const m = /^(qq|tencent|kugou|netease|kuwo|local|bodian|ytmusic|spotify|qishui|apple|feiniu|lx|navidrome):/i.exec(raw);
        if (m && m[1]) return m[1].toLowerCase();
        const fb = String(fallbackSource || '').trim().toLowerCase();
        return ICON_MAP[fb] ? fb : '';
    }
    if (typeof songOrSource === 'object') {
        const direct = String(songOrSource.source || songOrSource.src || songOrSource.platform || '').trim().toLowerCase();
        if (ICON_MAP[direct]) return direct;
        const keyStr = String(songOrSource.key || '').trim().toLowerCase();
        const km = /^(qq|tencent|kugou|netease|kuwo|local|bodian|ytmusic|spotify|qishui|apple|feiniu|lx|navidrome):/i.exec(keyStr);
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
