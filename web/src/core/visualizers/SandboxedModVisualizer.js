/* ============================================================
 * core/visualizers/SandboxedModVisualizer.js — L3-A 社区歌词样式沙箱引擎
 *
 * 安全隔离架构：
 *  1. 社区歌词 HTML/Canvas/WebGL 代码运行在 <iframe sandbox="allow-scripts">
 *     中（严格不授予 allow-same-origin），物理隔离 localStorage、AI 密钥、
 *     自建平台 Cookie 与本机后端 API。
 *  2. 注入严格 CSP（default-src 'none'; connect-src 'none'），杜绝恶意脚本
 *     发起网络请求外泄歌词或听歌记录。
 *  3. 宿主仅通过 postMessage 单向推送播放时钟、歌词数组、音能包络与用户参数。
 * ============================================================ */
import { VisualizerBase } from './VisualizerBase.js';
import { logCatch } from '../../services/log.js';

const TAG = 'sandboxedModVis';
const SANDBOX_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none';";

/**
 * 为沙箱入口 HTML 注入严格 CSP，防止社区视觉脚本发起外联或逃逸。
 * @param {string} rawHtml
 * @returns {string}
 */
export function buildSandboxedSrcdoc(rawHtml) {
    const html = String(rawHtml || '');
    const metaTag = `<meta http-equiv="Content-Security-Policy" content="${SANDBOX_CSP}">`;
    if (/<head\b[^>]*>/i.test(html)) {
        return html.replace(/<head\b[^>]*>/i, (m) => `${m}\n${metaTag}`);
    }
    return `<!DOCTYPE html><html><head><meta charset="UTF-8">${metaTag}</head><body>${html}</body></html>`;
}

/**
 * 把歌词行清洗为纯 JSON 可序列化快照，避免把 DOM 引用或内部对象传入沙箱。
 * @param {any[]} lines
 */
function serializeLines(lines) {
    if (!Array.isArray(lines)) return [];
    return lines.map((ln) => {
        const start = Number(ln && (ln.start !== undefined ? ln.start : ln.time)) || 0;
        const end = Number(ln && (ln.end !== undefined ? ln.end : start + (Number(ln.duration) || 4500))) || (start + 4500);
        const words = Array.isArray(ln && ln.words)
            ? ln.words.map((w) => ({
                text: String((w && (w.text ?? w.word ?? w.char)) || ''),
                start: Number(w && (w.start ?? w.startTime ?? start)) || start,
                duration: Number(w && (w.duration ?? (Number(w.end || 0) - Number(w.start || 0)))) || 220,
            }))
            : [];
        return {
            start,
            end,
            text: String((ln && (ln.original || ln.text || '')) || ''),
            translation: String((ln && (ln.translation || ln.trans || '')) || ''),
            romaji: String((ln && ln.romaji) || ''),
            words,
        };
    });
}

/**
 * @typedef {Object} SandboxedVisualizerSpec
 * @property {string} id
 * @property {string} modeId
 * @property {string} title
 * @property {string} entryHtml
 * @property {Record<string, any>} [settings]
 */

/**
 * 为指定社区歌词模组生成继承 VisualizerBase 的视觉器类，直接注册进 VisualizerManager。
 * @param {SandboxedVisualizerSpec} spec
 */
export function createSandboxedVisualizerClass(spec) {
    return class SandboxedModVisualizer extends VisualizerBase {
        /** @param {HTMLElement} [container] @param {Record<string, any>} [options] */
        constructor(container, options = {}) {
            super(container, options);
            /** @type {HTMLIFrameElement | null} */
            this._iframe = null;
            this._iframeReady = false;
            this._lastTimeMs = 0;
            this._lastActiveIdx = -1;
            this._modSettings = Object.assign({}, spec.settings || {});
        }

        getModeId() {
            return spec.modeId;
        }

        /** @param {Record<string, any>} payload */
        _post(payload) {
            if (!this._iframe || !this._iframeReady) return;
            try {
                const win = this._iframe.contentWindow;
                if (win) win.postMessage(payload, '*');
            } catch (e) { logCatch(TAG, e); }
        }

        _readTrackMeta() {
            try {
                const g = /** @type {any} */ (globalThis);
                const cur = g.currentSongData || null;
                return {
                    title: String((cur && (cur.title || cur.song)) || ''),
                    artist: String((cur && (cur.artist || cur.singer)) || ''),
                };
            } catch (e) {
                logCatch(TAG, e);
                return { title: '', artist: '' };
            }
        }

        _readAudioEnergy() {
            try {
                if (typeof document !== 'undefined' && document.documentElement) {
                    const raw = getComputedStyle(document.documentElement).getPropertyValue('--aria-energy');
                    const n = parseFloat(raw);
                    if (Number.isFinite(n)) return Math.max(0, Math.min(1, n));
                }
            } catch (e) { logCatch(TAG, e); }
            return 0;
        }

        _flushAll() {
            const meta = this._readTrackMeta();
            this._post({
                type: 'aria:init',
                modeId: spec.modeId,
                modId: spec.id,
                themeColor: this.themeColor,
                settings: this._modSettings,
            });
            this._post({
                type: 'aria:lyrics',
                lines: serializeLines(this.lines),
                title: meta.title,
                artist: meta.artist,
            });
            this._post({
                type: 'aria:frame',
                timeMs: this._lastTimeMs,
                timeSec: this._lastTimeMs / 1000,
                activeIndex: this._lastActiveIdx,
                energy: this._readAudioEnergy(),
                themeColor: this.themeColor,
            });
            this._post({ type: 'aria:state', running: this.isRunning });
        }

        onInit() {
            if (!this.viewContainer || typeof document === 'undefined') return;
            this.viewContainer.style.position = 'fixed';
            this.viewContainer.style.inset = '0';
            this.viewContainer.style.width = '100%';
            this.viewContainer.style.height = '100%';
            this.viewContainer.style.zIndex = '1';

            const iframe = document.createElement('iframe');
            iframe.className = 'aria-mod-vis-iframe';
            iframe.setAttribute('sandbox', 'allow-scripts');
            iframe.setAttribute('referrerpolicy', 'no-referrer');
            iframe.setAttribute('title', spec.title || spec.modeId);
            iframe.style.width = '100%';
            iframe.style.height = '100%';
            iframe.style.border = 'none';
            iframe.style.display = 'block';
            iframe.style.background = 'transparent';
            iframe.style.pointerEvents = 'none';

            this._iframe = iframe;
            this._iframeReady = false;
            iframe.addEventListener('load', () => {
                this._iframeReady = true;
                this._flushAll();
            });
            iframe.srcdoc = buildSandboxedSrcdoc(spec.entryHtml);
            this.viewContainer.appendChild(iframe);
        }

        onLyricsLoaded() {
            const meta = this._readTrackMeta();
            this._post({
                type: 'aria:lyrics',
                lines: serializeLines(this.lines),
                title: meta.title,
                artist: meta.artist,
            });
        }

        /** @param {number} timeMs @param {number} timeSec @param {number} activeIndex */
        onUpdate(timeMs, timeSec, activeIndex) {
            this._lastTimeMs = timeMs;
            this._lastActiveIdx = activeIndex;
            this._post({
                type: 'aria:frame',
                timeMs,
                timeSec,
                activeIndex,
                energy: this._readAudioEnergy(),
                themeColor: this.themeColor,
            });
        }

        /** @param {Record<string, any>} settings */
        onApplySettings(settings) {
            if (settings && typeof settings === 'object') {
                this._modSettings = Object.assign({}, this._modSettings, settings);
            }
            this._post({
                type: 'aria:settings',
                settings: this._modSettings,
                themeColor: this.themeColor,
            });
        }

        start() {
            super.start();
            this._post({ type: 'aria:state', running: true });
        }

        stop() {
            super.stop();
            this._post({ type: 'aria:state', running: false });
        }

        destroy() {
            this._iframeReady = false;
            if (this._iframe && this._iframe.parentNode) {
                this._iframe.parentNode.removeChild(this._iframe);
            }
            this._iframe = null;
            super.destroy();
        }
    };
}
