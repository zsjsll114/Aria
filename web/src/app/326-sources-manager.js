/* ============================================================
 * app/326-sources-manager.js — 设置页「全 11 平台按需音源中心」
 *
 * 设计目标：
 *  1. 展示全部 10 个平台勾选矩阵 + 底部 Navidrome 音乐服务器连接入口；
 *  2. 勾选/取消勾选直接驱动后端 extra_sources.py / selfhost_service.py 真按需启停进程，
 *     未勾选平台不在后台运行，零额外内存与 CPU 占用；
 *  3. 点击任一新增平台卡片展开专属配置/扫码/导入洛雪脚本面板；
 *     核心三平台（网易云/QQ/酷狗）继续复用下方既有自建设置卡片。
 * ============================================================ */
import Aria from './000-aria-ns.js';
import { translatePhrase } from '../core/i18n.js';
import {
    activateLxScript,
    checkExtraQr,
    deleteLxScript,
    fetchSourceRegistry,
    importLxScript,
    isExtraSource,
    listLxScripts,
    logoutExtraSource,
    requestExtraQr,
    savePlatformConfig,
    togglePlatformSource,
} from '../services/extraSourcesApi.js';
import { logCatch } from '../services/log.js';
import { esc } from '../utils/formatters.js';
import { platformIconSvg } from '../utils/platformIcons.js';
import { invalidateSelfhostCaches } from './selfhost-runtime.js';
import { mountCorePlatformDetail } from './selfhost-settings.js';

const TAG = 'sourcesManager';
const ROOT_ID = 'ariaSourcesManagerRoot';
const CHECK_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';

/** @param {string} zh */
function tx(zh) {
    try { return translatePhrase(zh); } catch (e) { logCatch(TAG, e); return zh; }
}

/** @param {string} id */
function byId(id) {
    return typeof document !== 'undefined' ? document.getElementById(id) : null;
}

const smState = {
    platforms: /** @type {Array<any>} */ ([]),
    selectedId: '',
    busyIds: new Set(),
    qr: /** @type {{ id: string, key: string, img: string, msg: string, timer: number }} */ ({
        id: '', key: '', img: '', msg: '', timer: 0,
    }),
    lxScripts: /** @type {Array<any>} */ ([]),
    lxActiveId: '',
    feedback: '',
};

function stopQrPoll() {
    if (smState.qr.timer) {
        clearInterval(smState.qr.timer);
        smState.qr.timer = 0;
    }
    smState.qr.id = '';
    smState.qr.key = '';
    smState.qr.img = '';
    smState.qr.msg = '';
}

function statusTextOf(p) {
    if (!p.enabled) return { text: tx('已停用 · 不占后台资源'), cls: '' };
    if (!p.installed) return { text: tx('未安装仓库'), cls: 'is-warn' };
    if (p.zeroProcess) {
        if (p.loggedIn) return { text: tx('零进程 · 已连接'), cls: 'is-live' };
        return { text: tx('零进程 · 待配置'), cls: '' };
    }
    if (p.alive) {
        return { text: p.loggedIn ? tx('运行中 · 已登录') : tx('运行中'), cls: 'is-live' };
    }
    if (p.starting) return { text: tx('启动中…'), cls: 'is-warn' };
    if (p.error) return { text: p.error, cls: 'is-err' };
    return { text: tx('未启动'), cls: '' };
}

function ensureHostContainer() {
    if (typeof document === 'undefined') return null;
    const sh = byId('selfhostContainer');
    if (!sh || !sh.parentElement) return null;
    let root = byId(ROOT_ID);
    if (!root) {
        root = document.createElement('div');
        root.id = ROOT_ID;
        root.className = 'sm-wrap';
        sh.parentElement.insertBefore(root, sh);
    }
    return root;
}

const EXTRA_GUIDES = {
    bodian: {
        summary: '查看波点音乐登录与使用教程',
        steps: [
            '1. 先勾选右上角开关启用波点音乐，待状态显示「运行中」。',
            '2. 点击「扫码登录」，打开手机端波点音乐 App 扫描二维码并确认。',
            '3. 登录成功后即可在搜索页与歌单中直接获取逐字歌词与高音质音频。',
        ],
    },
    qishui: {
        summary: '查看汽水音乐登录与 Cookie 获取教程',
        steps: [
            '1. 优先点击「扫码登录」，使用手机抖音 App 扫描二维码确认登录。',
            '2. 若遇到风控无法扫码：在浏览器登录汽水音乐网页版，按 F12 → Application → Cookies，复制 sessionid 的值。',
            '3. 在下方手动 Cookie 栏填入 sessionid=你的值 并点击「保存配置」。',
        ],
    },
    ytmusic: {
        summary: '查看 YouTube Music 代理与 Cookie 配置教程',
        steps: [
            '1. 网络受限地区请在「HTTP 代理地址」填入本地代理（如 http://127.0.0.1:10808）；留空时将自动尝试跟随系统代理。',
            '2. 不填 Cookie 也可直接搜索、听歌与查看歌词；如需同步个人歌单，登录 music.youtube.com 后按 F12 → Network，复制任意请求头中的 Cookie 填入即可。',
        ],
    },
    spotify: {
        summary: '查看 Spotify 登录教程（sp_dc / 开发者凭证与代理）',
        steps: [
            '方式 A（推荐，可拉取官方同步歌词）：浏览器登录 open.spotify.com → F12 → Application → Cookies → 复制 sp_dc 的值填入下方 sp_dc Cookie 栏。',
            '方式 B（官方应用凭证）：打开 developer.spotify.com/dashboard 创建 App，将 Redirect URI 填为 http://127.0.0.1:8001/callback，再复制 Client ID 与 Client Secret 填入。',
            '代理说明：国内网络请保持系统代理开启或在「HTTP 代理地址」中填写本地代理；留空时自动回退系统代理。',
        ],
        redirectUri: 'http://127.0.0.1:8001/callback',
    },
    apple: {
        summary: '查看 Apple Music 配置与逐字歌词教程',
        steps: [
            '1. 无需任何 Token 即可直接按地区（cn / us / jp）搜索目录与官方试听。',
            '2. 若需拉取逐字 TTML 歌词或个人资料库：浏览器登录 music.apple.com → F12 → Network，找到发往 amp-api.music.apple.com 的请求，复制请求头中的 Media-User-Token 填入即可。',
        ],
    },
    feiniu: {
        summary: '查看飞牛 NAS 音乐连接教程',
        steps: [
            '1. 确认飞牛 fnOS 已安装并启用「飞牛音乐」套件，且与本机处于同一局域网（或已开启 FN Connect）。',
            '2. 填写 NAS 访问地址（如 http://192.168.1.10:5666）与管理员/用户账号密码，远程访问时补充远程访问码。',
            '3. 点击「连接并登录」，成功后即零后台进程直连播放无损原流。',
        ],
    },
    lx: {
        summary: '查看洛雪自定义源导入教程',
        steps: [
            '1. 勾选启用「洛雪音源」，等待本地隔离沙箱宿主就绪。',
            '2. 点击「导入洛雪音源脚本」选择你自备的第三方 .js 音源文件，在下方列表点击「启用」即可生效。',
            '3. 出于合规与安全考虑，Aria 仅提供兼容协议宿主，不内置或分发任何第三方脚本。',
        ],
    },
    navidrome: {
        summary: '查看 Navidrome / OpenSubsonic 连接教程',
        steps: [
            '1. 填写自建 Navidrome 或任意兼容 OpenSubsonic / Subsonic API 的音乐服务器地址（如 http://192.168.1.10:4533）。',
            '2. 填入你的服务器用户名与密码，点击「保存并测试连接」。',
            '3. 该源采用纯 Python 零进程直连，不额外占用后台内存。',
        ],
    },
};

function renderPlatformGuideHtml(id) {
    const g = /** @type {Record<string, any>} */ (EXTRA_GUIDES)[id];
    if (!g) return '';
    const stepsHtml = g.steps.map((s) => `<div class="sm-guide-step">${esc(tx(s))}</div>`).join('');
    const copyRow = g.redirectUri ? `
        <div class="sm-guide-copy-row">
            <code class="sm-guide-code">${esc(g.redirectUri)}</code>
            <button type="button" class="setting-btn" data-sm-copy="${esc(g.redirectUri)}">${esc(tx('复制回调地址'))}</button>
        </div>
    ` : '';
    return `
        <details class="sm-guide">
            <summary>${esc(tx(g.summary))}</summary>
            <div class="sm-guide-body">
                ${stepsHtml}
                ${copyRow}
            </div>
        </details>
    `;
}

function renderDetailPanel(p) {
    if (!p) return '';
    const cfg = p.config || {};
    const statusInfo = statusTextOf(p);
    let bodyHtml = '';

    if (!isExtraSource(p.id)) {
        bodyHtml = `<div class="sm-core-host" data-sm-core-host="${esc(p.id)}"></div>`;
    } else if (p.id === 'bodian' || p.id === 'qishui') {
        const qrActive = smState.qr.id === p.id && smState.qr.img;
        bodyHtml = `
            <div class="sm-actions">
                <button type="button" class="setting-btn primary" data-sm-act="qr" data-sm-id="${esc(p.id)}"${!p.enabled ? ' disabled' : ''}>${esc(tx('扫码登录'))}</button>
                ${p.loggedIn ? `<button type="button" class="setting-btn danger" data-sm-act="logout" data-sm-id="${esc(p.id)}">${esc(tx('退出登录'))}</button>` : ''}
            </div>
            ${qrActive ? `
                <div class="sm-qr-box">
                    <img class="sm-qr-img" src="${esc(smState.qr.img)}" alt="" />
                    <div>
                        <div class="setting-label">${esc(p.id === 'qishui' ? tx('请使用抖音扫码登录汽水音乐') : tx('请使用波点音乐扫码登录'))}</div>
                        <div class="setting-desc">${esc(smState.qr.msg || tx('等待扫码确认…'))}</div>
                    </div>
                </div>
            ` : ''}
            ${p.id === 'qishui' ? `
                <div class="sm-form-grid">
                    <div class="sm-field is-full">
                        <label>${esc(tx('手动 Cookie（可选，如 sessionid=...）'))}</label>
                        <input type="text" class="sm-input" data-sm-field="cookie" value="${esc(cfg.cookie || '')}" placeholder="sessionid=..." />
                    </div>
                </div>
                <div class="sm-actions">
                    <button type="button" class="setting-btn" data-sm-act="save-cfg" data-sm-id="qishui">${esc(tx('保存配置'))}</button>
                </div>
            ` : ''}
        `;
    } else if (p.id === 'ytmusic') {
        bodyHtml = `
            <div class="sm-form-grid">
                <div class="sm-field">
                    <label>${esc(tx('HTTP 代理地址（可选）'))}</label>
                    <input type="text" class="sm-input" data-sm-field="proxy" value="${esc(cfg.proxy || '')}" placeholder="http://127.0.0.1:10808" />
                </div>
                <div class="sm-field">
                    <label>${esc(tx('地区代码'))}</label>
                    <input type="text" class="sm-input" data-sm-field="location" value="${esc(cfg.location || 'US')}" placeholder="US / JP / HK" />
                </div>
                <div class="sm-field is-full">
                    <label>${esc(tx('YouTube Cookie（可选，解锁个人歌单）'))}</label>
                    <input type="text" class="sm-input" data-sm-field="cookie" value="${esc(cfg.cookie || '')}" placeholder="SAPISID=...; __Secure-3PSID=..." />
                </div>
            </div>
            <div class="sm-actions">
                <button type="button" class="setting-btn primary" data-sm-act="save-cfg" data-sm-id="ytmusic">${esc(tx('保存配置'))}</button>
            </div>
        `;
    } else if (p.id === 'spotify') {
        bodyHtml = `
            <div class="setting-desc" style="margin:0;">${esc(tx('支持填写 sp_dc Cookie 或官方应用 Client ID / Secret；全曲受 DRM 保护，当前提供曲库、同步歌词与试听。'))}</div>
            <div class="sm-form-grid">
                <div class="sm-field">
                    <label>Client ID</label>
                    <input type="text" class="sm-input" data-sm-field="clientId" value="${esc(cfg.clientId || '')}" placeholder="Spotify Client ID" />
                </div>
                <div class="sm-field">
                    <label>Client Secret</label>
                    <input type="password" class="sm-input" data-sm-field="clientSecret" value="${esc(cfg.clientSecret || '')}" placeholder="Client Secret" />
                </div>
                <div class="sm-field">
                    <label>sp_dc Cookie</label>
                    <input type="password" class="sm-input" data-sm-field="spDc" value="${esc(cfg.spDc || '')}" placeholder="sp_dc" />
                </div>
                <div class="sm-field">
                    <label>${esc(tx('地区代码'))}</label>
                    <input type="text" class="sm-input" data-sm-field="market" value="${esc(cfg.market || 'US')}" placeholder="US / JP / HK" />
                </div>
                <div class="sm-field is-full">
                    <label>${esc(tx('HTTP 代理地址（可选，留空自动跟随系统代理）'))}</label>
                    <input type="text" class="sm-input" data-sm-field="proxy" value="${esc(cfg.proxy || '')}" placeholder="http://127.0.0.1:10808" />
                </div>
            </div>
            <div class="sm-actions">
                <button type="button" class="setting-btn primary" data-sm-act="save-cfg" data-sm-id="spotify">${esc(tx('保存并校验'))}</button>
                ${p.loggedIn ? `<button type="button" class="setting-btn danger" data-sm-act="logout" data-sm-id="spotify">${esc(tx('清除凭证'))}</button>` : ''}
            </div>
        `;
    } else if (p.id === 'apple') {
        bodyHtml = `
            <div class="setting-desc" style="margin:0;">${esc(tx('无需登录即可搜索目录与官方试听；填入 Media-User-Token 可解锁个人歌单与逐字 TTML 歌词。'))}</div>
            <div class="sm-form-grid">
                <div class="sm-field">
                    <label>${esc(tx('商店地区'))}</label>
                    <input type="text" class="sm-input" data-sm-field="storefront" value="${esc(cfg.storefront || 'cn')}" placeholder="cn / us / jp" />
                </div>
                <div class="sm-field">
                    <label>Developer Token (${esc(tx('可选，留空自动提取'))})</label>
                    <input type="password" class="sm-input" data-sm-field="developerToken" value="${esc(cfg.developerToken || '')}" placeholder="eyJhbGci..." />
                </div>
                <div class="sm-field is-full">
                    <label>Media-User-Token (${esc(tx('可选'))})</label>
                    <input type="password" class="sm-input" data-sm-field="mediaUserToken" value="${esc(cfg.mediaUserToken || '')}" placeholder="Media-User-Token" />
                </div>
            </div>
            <div class="sm-actions">
                <button type="button" class="setting-btn primary" data-sm-act="save-cfg" data-sm-id="apple">${esc(tx('保存配置'))}</button>
            </div>
        `;
    } else if (p.id === 'feiniu') {
        bodyHtml = `
            <div class="sm-form-grid">
                <div class="sm-field is-full">
                    <label>${esc(tx('飞牛 NAS 服务器地址'))}</label>
                    <input type="text" class="sm-input" data-sm-field="serverUrl" value="${esc(cfg.serverUrl || '')}" placeholder="http://192.168.1.10:5666" />
                </div>
                <div class="sm-field">
                    <label>${esc(tx('用户名'))}</label>
                    <input type="text" class="sm-input" data-sm-field="username" value="${esc(cfg.username || '')}" />
                </div>
                <div class="sm-field">
                    <label>${esc(tx('密码'))}</label>
                    <input type="password" class="sm-input" data-sm-field="password" value="${esc(cfg.password || '')}" />
                </div>
                <div class="sm-field is-full">
                    <label>${esc(tx('远程访问码（可选）'))}</label>
                    <input type="text" class="sm-input" data-sm-field="accessCode" value="${esc(cfg.accessCode || '')}" />
                </div>
            </div>
            <div class="sm-actions">
                <button type="button" class="setting-btn primary" data-sm-act="save-cfg" data-sm-id="feiniu">${esc(tx('连接并登录'))}</button>
                ${p.loggedIn ? `<button type="button" class="setting-btn danger" data-sm-act="logout" data-sm-id="feiniu">${esc(tx('退出登录'))}</button>` : ''}
            </div>
        `;
    } else if (p.id === 'navidrome') {
        bodyHtml = `
            <div class="sm-form-grid">
                <div class="sm-field is-full">
                    <label>${esc(tx('Navidrome 服务器地址'))}</label>
                    <input type="text" class="sm-input" data-sm-field="serverUrl" value="${esc(cfg.serverUrl || '')}" placeholder="http://192.168.1.10:4533" />
                </div>
                <div class="sm-field">
                    <label>${esc(tx('用户名'))}</label>
                    <input type="text" class="sm-input" data-sm-field="username" value="${esc(cfg.username || '')}" />
                </div>
                <div class="sm-field">
                    <label>${esc(tx('密码'))}</label>
                    <input type="password" class="sm-input" data-sm-field="password" value="${esc(cfg.password || '')}" />
                </div>
            </div>
            <div class="sm-actions">
                <button type="button" class="setting-btn primary" data-sm-act="save-cfg" data-sm-id="navidrome">${esc(tx('保存并测试连接'))}</button>
            </div>
        `;
    } else if (p.id === 'lx') {
        const scripts = smState.lxScripts || [];
        bodyHtml = `
            <div class="setting-desc" style="margin:0;">${esc(tx('要自己导入洛雪自定义源 .js 脚本才能用。脚本是第三方代码，Aria 不提供也不审核，来源由你自行负责。'))}</div>
            <div class="sm-actions">
                <button type="button" class="setting-btn primary" data-sm-act="lx-pick"${!p.enabled ? ' disabled' : ''}>${esc(tx('导入洛雪音源脚本'))}</button>
                <input type="file" id="smLxFileInput" accept=".js" style="display:none;" />
            </div>
            <div class="sm-lx-list">
                ${scripts.length ? scripts.map((s) => `
                    <div class="sm-lx-item${s.id === smState.lxActiveId ? ' is-active' : ''}">
                        <div>
                            <div class="sm-card-name">${esc(s.name)} <span style="opacity:.6;font-size:11px;">v${esc(s.version || '1.0')}</span></div>
                            ${s.description ? `<div class="sm-card-status">${esc(s.description)}</div>` : ''}
                        </div>
                        <div class="sm-actions">
                            ${s.id === smState.lxActiveId
                                ? `<span class="sm-repo-tag">${esc(tx('当前生效'))}</span>`
                                : `<button type="button" class="setting-btn" data-sm-act="lx-use" data-sm-sid="${esc(s.id)}">${esc(tx('启用'))}</button>`}
                            <button type="button" class="setting-btn danger" data-sm-act="lx-del" data-sm-sid="${esc(s.id)}">${esc(tx('删除'))}</button>
                        </div>
                    </div>
                `).join('') : `<div class="setting-desc" style="margin:0;">${esc(tx('尚未导入任何洛雪自定义源脚本'))}</div>`}
            </div>
        `;
    }

    return `
        <div class="sm-detail" data-sm-detail="${esc(p.id)}">
            <div class="sm-detail-head">
                <div class="sm-detail-title">
                    ${platformIconSvg(p.id)}
                    <span>${esc(p.label)}</span>
                    <span class="sm-card-status ${statusInfo.cls}">${esc(statusInfo.text)}</span>
                </div>
                <span class="sm-repo-tag">${esc(p.repo || '')}</span>
            </div>
            <div class="setting-desc" style="margin:0;">${esc(p.caps || '')}</div>
            ${isExtraSource(p.id) ? renderPlatformGuideHtml(p.id) : ''}
            ${bodyHtml}
            ${smState.feedback ? `<div class="setting-desc" style="margin:0;color:var(--aria-accent);">${esc(smState.feedback)}</div>` : ''}
        </div>
    `;
}

function renderManager() {
    const root = ensureHostContainer();
    if (!root) return;
    const mainList = smState.platforms.filter((p) => p.group !== 'server');
    const navidrome = smState.platforms.find((p) => p.id === 'navidrome');
    const selected = smState.platforms.find((p) => p.id === smState.selectedId) || null;

    const cardsHtml = mainList.map((p) => {
        const st = statusTextOf(p);
        const busy = smState.busyIds.has(p.id);
        return `
            <div class="sm-card${p.enabled ? ' is-enabled' : ''}${smState.selectedId === p.id ? ' is-selected' : ''}" data-sm-card="${esc(p.id)}">
                <span class="sm-card-ico">${platformIconSvg(p.id)}</span>
                <div class="sm-card-meta">
                    <div class="sm-card-name">${esc(p.label)}</div>
                    <div class="sm-card-status ${st.cls}">${esc(st.text)}</div>
                </div>
                <button type="button" class="sm-check${p.enabled ? ' is-on' : ''}" data-sm-toggle="${esc(p.id)}" aria-pressed="${p.enabled ? 'true' : 'false'}" aria-label="${esc(p.label)}"${busy ? ' disabled' : ''}>
                    ${p.enabled ? CHECK_SVG : ''}
                </button>
            </div>
        `;
    }).join('');

    const naviHtml = navidrome ? `
        <div class="sm-navidrome-bar${navidrome.enabled ? ' is-enabled' : ''}">
            <div>
                <div class="sm-card-name" style="display:flex;align-items:center;gap:6px;">
                    ${platformIconSvg('navidrome')}
                    <span>Navidrome</span>
                </div>
                <div class="sm-card-status">${esc(tx('Navidrome 是你自己架设的音乐服务器，可单独开启并填写地址连接。'))}</div>
            </div>
            <div class="sm-actions">
                <button type="button" class="setting-btn" data-sm-select="navidrome">${esc(tx('去设置连接'))}</button>
                <button type="button" class="sm-check${navidrome.enabled ? ' is-on' : ''}" data-sm-toggle="navidrome" aria-pressed="${navidrome.enabled ? 'true' : 'false'}" aria-label="Navidrome"${smState.busyIds.has('navidrome') ? ' disabled' : ''}>
                    ${navidrome.enabled ? CHECK_SVG : ''}
                </button>
            </div>
        </div>
    ` : '';

    root.innerHTML = `
        <div class="sm-head">
            <div>
                <div class="sm-title">${esc(tx('音源平台开关（按需启动，节省资源）'))}</div>
                <div class="sm-sub">${esc(tx('勾上你在用的平台。没勾的不会显示，停用的也不在后台运行；一个都不勾也能听本地音乐。'))}</div>
            </div>
            <div class="sm-actions">
                <button type="button" class="setting-btn" id="smOpenSelfFavBtn">${esc(tx('自建收藏'))}</button>
                <button type="button" class="setting-btn" id="smRefreshAllBtn">${esc(tx('刷新平台状态'))}</button>
            </div>
        </div>
        <div class="sm-grid">${cardsHtml}</div>
        <div class="sm-notes">
            <div>${esc(tx('新增平台全部基于本机 GitHub 开源仓库或自建服务器直连，不依赖第三方公网在线源；关闭开关立即结束后台进程。'))}</div>
            <div>${esc(tx('点击任意平台卡片即可在下方展开对应的登录、扫码、代理、上游参数或服务器连接设置。'))}</div>
        </div>
        ${naviHtml}
        ${renderDetailPanel(selected)}
    `;

    const coreHost = /** @type {HTMLElement|null} */ (root.querySelector('[data-sm-core-host]'));
    if (coreHost) {
        const coreId = coreHost.getAttribute('data-sm-core-host') || '';
        if (coreId) mountCorePlatformDetail(coreHost, coreId);
    }

    bindEvents(root);
}

function bindEvents(root) {
    byId('smRefreshAllBtn')?.addEventListener('click', () => refreshManager(true));
    byId('smOpenSelfFavBtn')?.addEventListener('click', () => {
        const selCore = ['netease', 'qq', 'kugou'].includes(smState.selectedId) ? smState.selectedId : 'netease';
        if (typeof window !== 'undefined' && typeof window.openSelfFavorites === 'function') {
            window.openSelfFavorites(selCore);
        }
    });

    root.querySelectorAll('[data-sm-toggle]').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const id = btn.getAttribute('data-sm-toggle');
            if (!id || smState.busyIds.has(id)) return;
            const cur = smState.platforms.find((p) => p.id === id);
            const nextEnabled = !(cur && cur.enabled);
            smState.busyIds.add(id);
            smState.feedback = '';
            renderManager();
            try {
                const res = await togglePlatformSource(id, nextEnabled);
                if (nextEnabled && isExtraSource(id)) {
                    smState.selectedId = id;
                    if (id === 'lx') await refreshLxScripts();
                }
                if (res && res.err) smState.feedback = res.err;
                else smState.feedback = nextEnabled ? tx('已启用并就绪') : tx('已停用并释放后台进程');
                invalidateSelfhostCaches();
            } catch (err) {
                logCatch(TAG, err);
            } finally {
                smState.busyIds.delete(id);
                await refreshManager(true);
            }
        });
    });

    root.querySelectorAll('[data-sm-card]').forEach((card) => {
        card.addEventListener('click', async () => {
            const id = card.getAttribute('data-sm-card') || '';
            if (!id) return;
            smState.selectedId = smState.selectedId === id ? '' : id;
            smState.feedback = '';
            stopQrPoll();
            if (smState.selectedId === 'lx') await refreshLxScripts();
            renderManager();
        });
    });

    root.querySelectorAll('[data-sm-select]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-sm-select') || '';
            smState.selectedId = id;
            smState.feedback = '';
            renderManager();
        });
    });

    root.querySelectorAll('[data-sm-copy]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const val = btn.getAttribute('data-sm-copy') || '';
            if (!val) return;
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                navigator.clipboard.writeText(val).then(() => {
                    smState.feedback = `${tx('已复制')}：${val}`;
                    renderManager();
                }).catch((e) => logCatch(TAG, e));
            }
        });
    });

    root.querySelectorAll('[data-sm-act="save-cfg"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-sm-id') || '';
            const panel = root.querySelector(`[data-sm-detail="${id}"]`);
            if (!id || !panel) return;
            /** @type {Record<string, string>} */
            const patch = {};
            panel.querySelectorAll('[data-sm-field]').forEach((inp) => {
                const k = inp.getAttribute('data-sm-field');
                if (k && 'value' in inp) patch[k] = String(/** @type {HTMLInputElement} */ (inp).value || '').trim();
            });
            smState.feedback = tx('正在保存并检测连接…');
            renderManager();
            const res = await savePlatformConfig(id, patch);
            smState.feedback = res.ok ? tx('配置已保存并连接成功') : (res.err || tx('配置保存失败'));
            await refreshManager(true);
        });
    });

    root.querySelectorAll('[data-sm-act="qr"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-sm-id') || '';
            if (!id) return;
            stopQrPoll();
            smState.feedback = '';
            const r = await requestExtraQr(id);
            if (!r.ok || !r.qrImg) {
                smState.feedback = r.err || tx('获取二维码失败');
                renderManager();
                return;
            }
            smState.qr = { id, key: String(r.key || ''), img: String(r.qrImg || ''), msg: tx('请扫码确认登录…'), timer: 0 };
            renderManager();
            smState.qr.timer = window.setInterval(async () => {
                const c = await checkExtraQr(id, smState.qr.key);
                if (c && c.loggedIn) {
                    stopQrPoll();
                    smState.feedback = tx('扫码登录成功');
                    await refreshManager(true);
                } else if (c && (c.status === 'expired' || c.status === 'error')) {
                    stopQrPoll();
                    smState.feedback = c.err || tx('二维码已过期，请重试');
                    renderManager();
                } else if (c && c.status === 'scanned') {
                    smState.qr.msg = tx('已扫码，请在手机端确认…');
                    renderManager();
                }
            }, 2200);
        });
    });

    root.querySelectorAll('[data-sm-act="logout"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-sm-id') || '';
            if (!id) return;
            stopQrPoll();
            await logoutExtraSource(id);
            smState.feedback = tx('已退出登录');
            await refreshManager(true);
        });
    });

    root.querySelectorAll('[data-sm-act="lx-pick"]').forEach((btn) => {
        btn.addEventListener('click', () => {
            byId('smLxFileInput')?.click();
        });
    });

    const lxInput = /** @type {HTMLInputElement|null} */ (byId('smLxFileInput'));
    if (lxInput) {
        lxInput.addEventListener('change', async () => {
            const file = lxInput.files && lxInput.files[0];
            if (!file) return;
            try {
                const code = await file.text();
                const r = await importLxScript(file.name, code);
                smState.feedback = r.ok ? tx('洛雪音源脚本导入成功') : (r.err || tx('导入失败'));
                await refreshLxScripts();
                await refreshManager(true);
            } catch (e) {
                logCatch(TAG, e);
            }
        });
    }

    root.querySelectorAll('[data-sm-act="lx-use"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const sid = btn.getAttribute('data-sm-sid') || '';
            if (!sid) return;
            await activateLxScript(sid);
            await refreshLxScripts();
            await refreshManager(true);
        });
    });

    root.querySelectorAll('[data-sm-act="lx-del"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const sid = btn.getAttribute('data-sm-sid') || '';
            if (!sid) return;
            await deleteLxScript(sid);
            await refreshLxScripts();
            await refreshManager(true);
        });
    });
}

async function refreshLxScripts() {
    try {
        const res = await listLxScripts();
        if (res && res.ok) {
            smState.lxScripts = Array.isArray(res.scripts) ? res.scripts : [];
            smState.lxActiveId = String(res.activeId || '');
        }
    } catch (e) { logCatch(TAG, e); }
}

async function refreshManager(force = false) {
    try {
        const list = await fetchSourceRegistry(force);
        if (Array.isArray(list) && list.length) {
            smState.platforms = list;
        }
        renderManager();
    } catch (e) {
        logCatch(TAG, e);
    }
}

function initSourcesManager() {
    if (typeof document === 'undefined') return;
    /* 启动后台静默拉一次注册表，让搜索栏/热门歌单第一时间拿到启用的平台 */
    fetchSourceRegistry(false).then((list) => {
        if (Array.isArray(list) && list.length) {
            smState.platforms = list;
            renderManager();
        }
    }).catch((e) => logCatch(TAG, e));

    /* 设置页切到 selfhost 时刷新平台实时状态 */
    document.addEventListener('click', (e) => {
        const t = e.target && /** @type {HTMLElement} */ (e.target).closest
            ? /** @type {HTMLElement} */ (e.target).closest('.settings-tab[data-tab="selfhost"]')
            : null;
        if (t) {
            setTimeout(() => refreshManager(true), 40);
        }
    });

    window.addEventListener('aria:settings-close', () => stopQrPoll());
}

Aria.sourcesManager = {
    refresh: () => refreshManager(true),
    selectPlatform(id) {
        smState.selectedId = String(id || '');
        refreshManager(true);
    },
};

initSourcesManager();
