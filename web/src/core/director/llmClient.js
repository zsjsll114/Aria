/* ============================================================
 * core/director/llmClient.js — 全厂商兼容的导演 LLM 客户端
 *
 * 衍生自 MIT 许可的 all-mode-director (Copyright (c) 2026 pomepii / wittyfunn)
 * 默认复用 Aria 的 AI 设置（OpenAI / DeepSeek / 通义 / 智谱 / Kimi / 豆包 /
 * 硅基流动 / OpenRouter / Anthropic / Gemini 反代），亦支持独立覆盖与本机 Ollama/LM Studio。
 * ============================================================ */
import { AI_PROVIDERS } from '../../config/constants.js';
import { GEMINI_DEFAULT_MODEL, cleanApiBase, geminiGenerateContent } from '../../services/aiClient.js';

export const DIRECTOR_PROVIDERS = Object.freeze({
    openai: { label: 'OpenAI', url: 'https://api.openai.com/v1', thinking: 'reasoning_effort' },
    deepseek: { label: 'DeepSeek 深度求索', url: 'https://api.deepseek.com', thinking: 'thinking' },
    dashscope: { label: '阿里云百炼（通义千问）', url: 'https://dashscope.aliyuncs.com/compatible-mode/v1', thinking: 'enable_thinking' },
    zhipu: { label: '智谱 BigModel（GLM）', url: 'https://open.bigmodel.cn/api/paas/v4', thinking: 'thinking' },
    moonshot: { label: '月之暗面 Kimi', url: 'https://api.moonshot.cn/v1' },
    volcengine: { label: '火山方舟（豆包）', url: 'https://ark.cn-beijing.volces.com/api/v3', thinking: 'thinking' },
    siliconflow: { label: '硅基流动 SiliconFlow', url: 'https://api.siliconflow.cn/v1', thinking: 'enable_thinking' },
    openrouter: { label: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
    anthropic: { label: 'Anthropic (Claude)', url: 'https://api.anthropic.com/v1', format: 'anthropic' },
    gemini: { label: 'Google Gemini（反代/官方）', url: 'https://generativelanguage.googleapis.com/v1beta/openai', thinking: 'reasoning_effort' },
    ollama: { label: 'Ollama（本机）', url: 'http://localhost:11434/v1', local: true },
    lmstudio: { label: 'LM Studio（本机）', url: 'http://localhost:1234/v1', local: true },
    custom: { label: '自定义（OpenAI 兼容）', url: '' },
});

const THINKING_OFF = Object.freeze({
    thinking: { type: 'disabled' },
    enable_thinking: false,
    reasoning_effort: 'low',
    none: null,
});

const HOST_RULES = [
    [/deepseek\.com/, 'thinking'],
    [/bigmodel\.cn/, 'thinking'],
    [/volces\.com/, 'thinking'],
    [/dashscope|aliyuncs\.com/, 'enable_thinking'],
    [/siliconflow/, 'enable_thinking'],
    [/api\.openai\.com/, 'reasoning_effort'],
    [/generativelanguage\.googleapis\.com/, 'reasoning_effort'],
];

const TIMEOUT_MS = 45000;
const MAX_TOKENS = 1200;
const MAX_ATTEMPTS = 6;
const OPTIONAL_FIELDS = ['response_format', 'thinking', 'enable_thinking', 'reasoning_effort', 'temperature'];

/** @param {string} url */
export function isLocalUrl(url) {
    return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(String(url || '').trim());
}

/** @param {{ method?: string, provider?: string, url?: string }} opts */
export function thinkingFieldsFor({ method = 'auto', provider = '', url = '' }) {
    let resolved = method;
    if (!resolved || resolved === 'auto') {
        resolved = DIRECTOR_PROVIDERS[provider]?.thinking
            || HOST_RULES.find(([re]) => re.test(String(url || '').toLowerCase()))?.[1]
            || 'none';
    }
    const spec = THINKING_OFF[resolved];
    if (!spec) return {};
    if (resolved === 'thinking') return { thinking: spec };
    if (resolved === 'enable_thinking') return { enable_thinking: spec };
    if (resolved === 'reasoning_effort') return { reasoning_effort: spec };
    return {};
}

/** @param {string} base @param {string} endpoint */
export function endpointUrl(base, endpoint) {
    let url = String(base || '').trim();
    if (!url) return null;
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    const cut = url.search(/[?#]/);
    const query = cut === -1 ? '' : url.slice(cut);
    let path = (cut === -1 ? url : url.slice(0, cut)).replace(/\/+$/, '').replace(/\/(chat\/completions|messages|models)$/i, '');
    if (/^https?:\/\/[^/]+$/i.test(path)) path += '/v1';
    return `${path}/${endpoint}${query}`;
}

/** 从模型输出剥离 <think> 与 Markdown 代码块后解析 JSON 对象 */
export function extractJson(raw) {
    let text = String(raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    if (text.startsWith('```')) text = text.replace(/^```[a-zA-Z]*\s*/, '').replace(/\s*```$/, '').trim();
    if (!text.startsWith('{')) {
        const start = text.indexOf('{');
        const end = text.lastIndexOf('}');
        if (start !== -1 && end > start) text = text.slice(start, end + 1);
    }
    return JSON.parse(text);
}

function redact(text, apiKey) {
    return String(text || '')
        .split(apiKey || '\u0000').join('[已隐藏]')
        .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]{8,}/gi, '$1[已隐藏]')
        .replace(/("?(?:api[_-]?key|authorization|token)"?\s*[:=]\s*"?)[^"\s,}]{8,}/gi, '$1[已隐藏]');
}

function explainStatus(status) {
    return ({
        401: '密钥无效或已过期',
        402: '账户余额不足',
        403: '没有权限或来源被拒绝',
        404: '地址或模型名不存在',
        429: '请求频率超限或额度用完',
    }[status] ?? (status >= 500 ? '服务商返回异常，请稍后再试' : ''));
}

function usageOf(usage) {
    return {
        input: Number(usage?.prompt_tokens ?? usage?.promptTokenCount ?? usage?.input_tokens) || 0,
        output: Number(usage?.completion_tokens ?? usage?.candidatesTokenCount ?? usage?.output_tokens) || 0,
        cached: Number(usage?.prompt_cache_hit_tokens ?? usage?.prompt_tokens_details?.cached_tokens ?? usage?.cachedContentTokenCount) || 0,
        reasoning: Number(usage?.completion_tokens_details?.reasoning_tokens ?? usage?.thoughtsTokenCount) || 0,
    };
}

function contentOf(message) {
    const content = message?.content;
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) return content.map((p) => (typeof p === 'string' ? p : p?.text || '')).join('');
    return '';
}

function nextCompat(compat, body, errorText) {
    const text = String(errorText || '').toLowerCase();
    if ((compat.maxTokensField ?? 'max_tokens') === 'max_tokens' && text.includes('max_tokens')) {
        return { ...compat, maxTokensField: 'max_completion_tokens' };
    }
    const named = OPTIONAL_FIELDS.find((f) => f in body && text.includes(f));
    const field = named ?? OPTIONAL_FIELDS.find((f) => f in body);
    if (!field) return null;
    return { ...compat, drop: [...new Set([...(compat.drop || []), field])] };
}

/**
 * 解析当前生效的 LLM 配置（独立覆盖优先，否则读取 Aria 全局 appSettings.ai）
 * @param {any} directorConfig
 * @param {any} appAiSettings
 */
export function resolveEndpointConfig(directorConfig, appAiSettings) {
    if (directorConfig?.useCustomEndpoint) {
        const provider = directorConfig.customProvider || 'openai';
        const preset = DIRECTOR_PROVIDERS[provider] || DIRECTOR_PROVIDERS.custom;
        const baseUrl = String(directorConfig.customBaseUrl || '').trim() || preset.url || '';
        const model = String(directorConfig.customModel || '').trim()
            || AI_PROVIDERS[provider]?.defaultModel
            || (provider === 'gemini' ? GEMINI_DEFAULT_MODEL : '');
        const apiKey = String(directorConfig.customApiKey || '').trim();
        const isNativeGemini = provider === 'gemini' && !/\/openai\b/i.test(baseUrl);
        return {
            source: 'custom',
            provider,
            format: isNativeGemini ? 'gemini' : (preset.format === 'anthropic' ? 'anthropic' : 'openai'),
            baseUrl,
            model,
            apiKey,
            proxyToken: '',
            thinkingMethod: directorConfig.thinkingMethod || 'auto',
            local: Boolean(preset.local || isLocalUrl(baseUrl)),
        };
    }

    const ai = appAiSettings || {};
    const provider = String(ai.provider || 'openai');
    const saved = (ai.providerConfigs && ai.providerConfigs[provider]) || {};
    const meta = AI_PROVIDERS[provider] || AI_PROVIDERS.openai;
    const baseUrl = String(saved.apiBase || ai.apiBase || meta.defaultBase || '').trim();
    const model = String(saved.model || ai.model || meta.defaultModel || (provider === 'gemini' ? GEMINI_DEFAULT_MODEL : '')).trim();
    const apiKey = String(saved.apiKey || ai.apiKey || '').trim();
    const format = meta.format === 'gemini' ? 'gemini' : (meta.format === 'anthropic' ? 'anthropic' : 'openai');
    return {
        source: 'aria',
        provider,
        format,
        baseUrl,
        model,
        apiKey,
        proxyToken: String(ai.proxyToken || '').trim(),
        thinkingMethod: directorConfig?.thinkingMethod || 'auto',
        local: isLocalUrl(baseUrl),
    };
}

/**
 * 发起 JSON 结构化 LLM 调用（自动适配 Gemini / Anthropic / OpenAI 兼容端点）
 * @param {{ endpoint: ReturnType<typeof resolveEndpointConfig>, system: string, user: string, temperature?: number, compat?: any, fetchImpl?: typeof fetch, signal?: AbortSignal }} args
 */
export async function callDirectorJson({ endpoint, system, user, temperature = 0.25, compat: startCompat = {}, fetchImpl, signal }) {
    if (!endpoint?.baseUrl && endpoint?.format !== 'gemini') {
        throw new Error('还没有配置 AI 接口地址');
    }
    if (!endpoint?.model) {
        throw new Error('还没有配置 AI 模型名称');
    }
    if (!endpoint.local && !endpoint.apiKey && endpoint.format !== 'gemini') {
        throw new Error('还没有填写 AI API Key（本机 Ollama / LM Studio 可留空）');
    }

    const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const elapsed = () => Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started);

    // 1. 原生 Gemini / Aria 反代 Worker 通道（沿用 x-proxy-token + x-goog-api-key）
    if (endpoint.format === 'gemini') {
        const res = await geminiGenerateContent({
            prompt: user,
            systemInstruction: system,
            apiKey: endpoint.apiKey,
            apiBase: cleanApiBase(endpoint.baseUrl, true),
            model: endpoint.model,
            proxyToken: endpoint.proxyToken,
            useProxy: true,
            signal: signal || null,
            timeoutMs: TIMEOUT_MS,
        });
        if (!res.ok) throw new Error(res.error || 'Gemini 请求失败');
        const json = extractJson(res.text || '');
        return {
            json,
            usage: usageOf(res.data?.usageMetadata),
            ms: elapsed(),
            compat: startCompat,
        };
    }

    const doFetch = fetchImpl || globalThis.fetch;
    if (typeof doFetch !== 'function') throw new Error('当前环境不支持 fetch');

    // 2. Anthropic Messages 原生通道
    if (endpoint.format === 'anthropic') {
        const url = endpointUrl(endpoint.baseUrl, 'messages');
        const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const onAbort = () => ctl?.abort();
        if (signal && ctl) signal.addEventListener('abort', onAbort, { once: true });
        const timer = ctl ? setTimeout(() => ctl.abort(), TIMEOUT_MS) : null;
        try {
            const resp = await doFetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-api-key': endpoint.apiKey,
                    'anthropic-version': '2023-06-01',
                },
                body: JSON.stringify({
                    model: endpoint.model,
                    system,
                    max_tokens: MAX_TOKENS,
                    temperature,
                    messages: [{ role: 'user', content: user }],
                }),
                signal: ctl?.signal,
            });
            const data = await resp.json().catch(() => null);
            if (!resp.ok) {
                const detail = redact(data?.error?.message || `HTTP ${resp.status}`, endpoint.apiKey);
                throw new Error(`${explainStatus(resp.status) || `请求失败 (${resp.status})`}：${detail}`);
            }
            const text = Array.isArray(data?.content) ? data.content.map((c) => c?.text || '').join('') : '';
            return { json: extractJson(text), usage: usageOf(data?.usage), ms: elapsed(), compat: startCompat };
        } finally {
            if (timer) clearTimeout(timer);
            if (signal && onAbort) signal.removeEventListener('abort', onAbort);
        }
    }

    // 3. OpenAI 兼容通道（自动剥离厂商不支持的可选参数并记住 compat）
    const url = endpointUrl(endpoint.baseUrl, 'chat/completions');
    if (!url) throw new Error('接口地址无效');
    let compat = { drop: [], ...startCompat };
    const thinking = thinkingFieldsFor({
        method: endpoint.thinkingMethod,
        provider: endpoint.provider,
        url,
    });

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        const body = {
            model: endpoint.model,
            messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
            temperature,
            stream: false,
            response_format: { type: 'json_object' },
            ...thinking,
        };
        body[compat.maxTokensField ?? 'max_tokens'] = MAX_TOKENS;
        for (const field of compat.drop || []) delete body[field];

        const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const onAbort = () => ctl?.abort();
        if (signal && ctl) signal.addEventListener('abort', onAbort, { once: true });
        const timer = ctl ? setTimeout(() => ctl.abort(), TIMEOUT_MS) : null;
        let resp;
        try {
            resp = await doFetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(endpoint.apiKey ? { Authorization: `Bearer ${endpoint.apiKey}` } : {}),
                },
                body: JSON.stringify(body),
                signal: ctl?.signal,
            });
        } catch (err) {
            if (err?.name === 'AbortError') {
                throw new Error(signal?.aborted ? '已取消' : 'AI 导演请求超时', { cause: err });
            }
            throw new Error(`无法连接 AI 接口：${redact(err?.message || err, endpoint.apiKey)}`, { cause: err });
        } finally {
            if (timer) clearTimeout(timer);
            if (signal && onAbort) signal.removeEventListener('abort', onAbort);
        }

        if (resp.ok) {
            const data = await resp.json().catch(() => null);
            if (!data) throw new Error('接口返回的不是有效 JSON');
            const choice = data?.choices?.[0];
            const text = contentOf(choice?.message);
            const usage = usageOf(data?.usage);
            if (!text) {
                throw new Error(choice?.finish_reason === 'length'
                    ? '输出被长度上限截断：请尝试在导演设置中切换关闭思考的方式或更换模型'
                    : '接口返回了空内容');
            }
            let json;
            try {
                json = extractJson(text);
            } catch {
                throw new Error(`模型未按要求返回 JSON：${text.slice(0, 120)}`);
            }
            return { json, usage, ms: elapsed(), compat };
        }

        const errText = await resp.text().catch(() => '');
        if ((resp.status === 400 || resp.status === 422) && attempt < MAX_ATTEMPTS - 1) {
            const next = nextCompat(compat, body, errText);
            if (next) {
                compat = next;
                continue;
            }
        }
        const hint = explainStatus(resp.status);
        throw new Error(`${hint || `HTTP ${resp.status}`}：${redact(errText.slice(0, 180), endpoint.apiKey)}`);
    }

    throw new Error('尝试兼容参数后仍被接口拒绝');
}

/** 测试当前配置连接 */
export async function testDirectorConnection({ endpoint, compat, fetchImpl }) {
    const res = await callDirectorJson({
        endpoint,
        compat,
        fetchImpl,
        temperature: 0,
        system: '只输出一个 JSON 对象：{"ok": true, "word": "一个描述夜晚的中文词"}',
        user: 'ping',
    });
    return {
        ok: Boolean(res.json?.ok !== false),
        word: String(res.json?.word || ''),
        ms: res.ms,
        usage: res.usage,
        compat: res.compat,
    };
}
