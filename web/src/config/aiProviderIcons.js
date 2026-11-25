/* ============================================================
 * config/aiProviderIcons.js — 主流大模型与 API 网关官方品牌图标
 * 资源全部落盘于 web/src/img/providers/*.svg，来源：
 * - OpenCode 官方供应商库 (anomalyco/models.dev/logos)
 * - @lobehub/icons-static-svg 官方彩色/单色矢量标志
 * 离线可用，经 <img> 渲染天然隔离各 SVG 内部 gradient ID，不串台、无字符串拼装。
 * ============================================================ */

/** @type {Set<string>} */
const KNOWN_PROVIDER_ICONS = new Set([
    'openai', 'anthropic', 'gemini', 'deepseek', 'openrouter',
    'siliconflow', 'siliconflow-intl', 'moonshot', 'volcengine', 'z-ai',
    'aliyun', 'minimax', 'hunyuan', 'qianfan', 'stepfun',
    'xai', 'groq', 'mistral', 'together', 'fireworks',
    'cerebras', 'cohere', 'perplexity', 'nvidia', 'huggingface',
    'vercel', 'cloudflare', 'aihubmix', '302ai', 'ollama',
    'lmstudio', 'custom'
]);

/** @type {Record<string, string>} */
const PROVIDER_ACCENTS = {
    openai: '#10a37f',
    anthropic: '#d97757',
    gemini: '#3186ff',
    deepseek: '#4d6bfe',
    openrouter: '#6466f1',
    siliconflow: '#6e29f6',
    'siliconflow-intl': '#6e29f6',
    moonshot: '#1783ff',
    volcengine: '#006eff',
    'z-ai': '#3859ff',
    aliyun: '#00cec9',
    minimax: '#e11d48',
    hunyuan: '#0055e9',
    qianfan: '#2464f5',
    stepfun: '#0ea5e9',
    xai: '#ffffff',
    groq: '#f55036',
    mistral: '#fa500f',
    together: '#0f6fff',
    fireworks: '#5019c5',
    cerebras: '#f15a29',
    cohere: '#39594d',
    perplexity: '#22b8cd',
    nvidia: '#74b71b',
    huggingface: '#ffd21e',
    vercel: '#ffffff',
    cloudflare: '#f38020',
    aihubmix: '#006ffb',
    '302ai': '#8e47ff',
    ollama: '#ffffff',
    lmstudio: '#4338ca',
    custom: '#64748b'
};

/**
 * 构建供应商官方 SVG 图标容器（<img> 引用本地离线矢量图标，避免多处内联时的 defs/gradient ID 冲突）
 * @param {string} providerId
 * @returns {HTMLSpanElement}
 */
export function createAiProviderIconEl(providerId) {
    const id = KNOWN_PROVIDER_ICONS.has(providerId) ? providerId : 'custom';
    const wrap = document.createElement('span');
    wrap.className = 'setting-dd-ico';
    wrap.setAttribute('aria-hidden', 'true');

    const img = document.createElement('img');
    img.className = 'setting-dd-ico-img';
    img.src = `src/img/providers/${id}.svg`;
    img.alt = '';
    img.width = 16;
    img.height = 16;
    img.decoding = 'async';
    wrap.appendChild(img);
    return wrap;
}

/**
 * @param {string} providerId
 * @returns {string}
 */
export function getAiProviderColor(providerId) {
    return PROVIDER_ACCENTS[providerId] || PROVIDER_ACCENTS['custom'] || '#64748b';
}
