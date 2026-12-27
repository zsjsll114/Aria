/**
 * core/aiAnalyzer.js — AI 智能情绪分析
 * 调用 GPT-4o / Gemini 提取歌词情绪，生成主题 JSON，流式 SSE 读取
 * ★ 排版分页（line_analyses）不走 LLM：由 proceduralLayout.js 程序化生成
 *   （folia 作者方案：文字测量 + 二维搜索 + 情绪词典，确定性输出）
 */
import { state } from '../infrastructure/state.js';
import { eventBus, EVENTS } from '../infrastructure/eventBus.js';
import { AI_PROVIDERS } from '../config/constants.js';
import { hasRealWordTiming, realWordsOf } from '../parsers/wordTiming.js'; // 逐字兜底后区分真实/合成节拍
import { aiCacheGet, aiCacheSet } from '../services/aiCache.js';
import { applyAITheme } from './themeEngine.js';
import { t } from './i18n.js';
import { cleanApiBase, buildGeminiUrl, GEMINI_DEFAULT_MODEL } from '../services/aiClient.js';
import { logInfo, logWarn, logError } from '../services/log.js';

/** 获取歌词纯文本（从 state.lyrics 数组中提取）
 * 逐字歌词：附带每行时长与高潮区间加权信息，帮助 AI 精准识别高潮/副歌
 */
export function getLyricsTextForAI() {
    if (!state.lyrics || state.lyrics.length === 0) return '';
    
    const chorusList = (state.fullChorusSegments && state.fullChorusSegments.length > 0)
        ? state.fullChorusSegments
        : ((state.currentChorusSegments && state.currentChorusSegments.length > 0) ? state.currentChorusSegments : []);

    /**
     * @param {number} lineStartSec
     * @param {number} lineEndSec
     * @returns {boolean}
     */
    const isLineInChorus = (lineStartSec, lineEndSec) => {
        if (!chorusList || chorusList.length === 0) return false;
        return /** @type {any[]} */ (chorusList).some(seg => {
            const s = seg.start;
            const e = seg.end;
            return (lineStartSec >= s && lineStartSec <= e) || (lineEndSec >= s && lineEndSec <= e) || (lineStartSec <= s && lineEndSec >= e);
        });
    };

    /* 只认**真实**逐字：renderLyrics 会给行级歌词兜底合成 words，那是按行时长摊平
       的近似节拍、还被 maxLineMs 截断过。用它算 duration 再打 ★/◆ 权重喂给 LLM，
       等于让 AI 信一套编造的节奏（实测会把 20s 的行报成 10s 并标成重点行）。 */
    const hasWordByWord = hasRealWordTiming(state.lyrics);
    if (hasWordByWord) {
        const lines = [];
        for (let i = 0; i < state.lyrics.length; i++) {
            const l = state.lyrics[i];
            let text;
            let duration;
            let lineStart;
            let lineEnd;
            const realWords = realWordsOf(l);
            if (realWords) {
                text = '';
                for (let j = 0; j < realWords.length; j++) {
                    const w = /** @type {any} */ (realWords[j]);
                    const isLatin = !/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff\u3040-\u309f\u30a0-\u30ff]/u.test(w.text) && /^[\p{L}\p{M}\p{N}\s\p{P}\p{S}]+$/u.test(w.text) && /[\p{L}]/u.test(w.text);
                    if (isLatin && j > 0) text += ' ';
                    text += w.text;
                }
                lineStart = (/** @type {any} */ (realWords[0])).start;
                            lineEnd = (/** @type {any} */ (realWords[realWords.length - 1])).end;
                duration = lineEnd - lineStart;
            } else if (l.original) {
                text = l.original;
                lineStart = (l.start || 0) * (l.start > 1000 ? 1 : 1000);
                lineEnd = (l.end || 0) * (l.end > 1000 ? 1 : 1000);
                duration = lineEnd - lineStart;
            } else {
                text = l.text || '';
                lineStart = (l.start || 0) * (l.start > 1000 ? 1 : 1000);
                lineEnd = (l.end || 0) * (l.end > 1000 ? 1 : 1000);
                duration = lineEnd - lineStart;
            }
            if (!text.trim()) continue;

            const inChorus = isLineInChorus(lineStart / 1000, lineEnd / 1000);
            const weight = inChorus ? '★[CHORUS]' : (duration > 3000 ? '★' : duration > 1500 ? '◆' : '');
            lines.push(`L${i} ${weight ? `[${duration}ms]${weight} ${text}` : `[${duration}ms] ${text}`}`);
        }
        return lines.join('\n').substring(0, 6000);
    } else {
        const lines = [];
        for (let i = 0; i < state.lyrics.length; i++) {
            const l = state.lyrics[i];
            const text = l.original || l.text || '';
            if (!text.trim()) continue;
            const lineStartSec = (l.start || 0) > 1000 ? l.start / 1000 : (l.start || 0);
            const lineEndSec = (l.end || 0) > 1000 ? l.end / 1000 : (l.end || 0);
            const inChorus = isLineInChorus(lineStartSec, lineEndSec);
            const tag = inChorus ? '★[CHORUS] ' : '';
            lines.push(`L${i} ${tag}${text}`);
        }
        return lines.join('\n').substring(0, 6000);
    }
}

/** 根据 provider 构建 AI 请求的 URL、headers 和 body（唯一实现；
 *  200-settings-panel.js 曾有一份本地副本，已改为复用本导出） */
/**
 * @param {string} provider
 * @param {string} apiKey
 * @param {string} apiBase
 * @param {string} model
 * @param {string} systemPrompt
 * @param {string} userPrompt
 * @param {boolean} stream
 * @param {boolean} isReasoningModel
 * @param {boolean} [useProxy]
 * @returns {any}
 */
export function buildAIRequest(provider, apiKey, apiBase, model, systemPrompt, userPrompt, stream, isReasoningModel, useProxy = true) {
    const providerCfg = /** @type {Record<string, any>} */ (AI_PROVIDERS)[provider] || AI_PROVIDERS.openai;
    const format = providerCfg.format || (provider === 'gemini' ? 'gemini' : (provider === 'anthropic' ? 'anthropic' : 'openai'));
    const useGeminiProxy = format === 'gemini' && useProxy !== false;
    /* ★ 模型原生最大输出 Token：按「provider + 模型名」回落模型上限，
       Gemini 3.5 Flash Lite / 3.5 Flash 放开到 65536，其余 8192。
       注意用「回退默认后的最终模型名」（mdl）判断，与调用方传空 model 时行为一致 */
    /** @param {string} mdl @returns {number} */
function modelMaxOutput(mdl) {
        return (format === 'gemini' && /(3\.5[-_]?|flash[-_]?lite)/.test(mdl)) ? 65536 : 8192;
    }
    if (format === 'gemini') {
        const base = cleanApiBase(apiBase, useGeminiProxy);
        const mdl = (model || GEMINI_DEFAULT_MODEL).trim();
        const action = stream ? 'streamGenerateContent' : 'generateContent';
        const url = buildGeminiUrl({ apiBase: base, model: mdl, apiKey, action, stream });
        /** @type {{maxOutputTokens:number, thinkingConfig?:any, temperature?:number}} */
        const genConfig = { maxOutputTokens: modelMaxOutput(mdl) };
        /* ★ Gemini 思考模型（2.5+）支持 thinkingConfig，且不设 temperature 避免报错 */
        if (isReasoningModel) {
            genConfig.thinkingConfig = { thinkingBudget: -1 };
        } else {
            genConfig.temperature = 0.7;
        }
        /** @type {{contents: any[], generationConfig: any, systemInstruction?: any}} */
        const body = {
            contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
            generationConfig: genConfig
        };
        if (systemPrompt && systemPrompt.trim()) {
            body.systemInstruction = { parts: [{ text: systemPrompt }] };
        }
        /* ★ 自建反代令牌（可选）：appSettings.ai.proxyToken 经 x-proxy-token 头携带，
           供 Cloudflare 反代（docs/cf-gemini-auth-worker.js）做 Token 鉴权防滥用 */
        const proxyToken = (globalThis.appSettings && globalThis.appSettings.ai && globalThis.appSettings.ai.proxyToken || '').trim();
        /** @type {Record<string, string>} */
        const headers = { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey };
        if (useGeminiProxy && proxyToken) headers['x-proxy-token'] = proxyToken;
        return { url, headers, body: JSON.stringify(body) };
    } else if (format === 'anthropic') {
        const baseRaw = (apiBase || providerCfg.defaultBase || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
        const url = baseRaw.endsWith('/messages')
            ? baseRaw
            : (/\/v\d+$/.test(baseRaw) ? `${baseRaw}/messages` : `${baseRaw}/v1/messages`);
        const mdl = model || providerCfg.defaultModel;
        /** @type {{model:any, max_tokens:number, messages:any[], stream:boolean, system?:string, temperature?:number}} */
        const body = {
            model: mdl,
            max_tokens: modelMaxOutput(mdl),
            messages: [{ role: 'user', content: userPrompt }],
            stream: !!stream
        };
        if (systemPrompt && systemPrompt.trim()) body.system = systemPrompt.trim();
        if (!isReasoningModel) body.temperature = 0.7;
        return {
            url,
            headers: {
                'Content-Type': 'application/json',
                'x-api-key': apiKey,
                'anthropic-version': '2023-06-01',
                'anthropic-dangerous-direct-browser-access': 'true'
            },
            body: JSON.stringify(body)
        };
    } else {
        const base = (apiBase || providerCfg.defaultBase || 'https://api.openai.com/v1').replace(/\/+$/, '');
        const mdl = model || providerCfg.defaultModel;
        const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
        /** @type {{model:any, messages:any[], stream:boolean, max_tokens:number, temperature?:number}} */
        const body = {
            model: mdl,
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt }
            ],
            stream: !!stream,
            max_tokens: modelMaxOutput(mdl)
        };
        if (!isReasoningModel) body.temperature = 0.7;
        const authKey = (apiKey || '').trim() || (providerCfg.noAuthRequired ? provider : '');
        /** @type {Record<string, string>} */
        const headers = { 'Content-Type': 'application/json' };
        if (authKey) headers.Authorization = `Bearer ${authKey}`;
        return { url, headers, body: JSON.stringify(body) };
    }
}

/** 从流式响应的 chunk 中提取文本 */
/**
 * @param {string} provider
 * @param {any} chunk
 * @returns {{text:string, finishReason:string|null}}
 */
export function extractAIStreamChunk(provider, chunk) {
    const cfg = /** @type {Record<string, any>} */ (AI_PROVIDERS)[provider];
    const format = (cfg && cfg.format) || (provider === 'gemini' ? 'gemini' : (provider === 'anthropic' ? 'anthropic' : 'openai'));
    if (format === 'gemini') {
        if (chunk.candidates && chunk.candidates[0]) {
            const c = chunk.candidates[0];
            let text = '';
            if (c.content && c.content.parts) {
                for (const part of c.content.parts) { if (part.text) text += part.text; }
            }
            return { text, finishReason: c.finishReason || null };
        }
        return { text: '', finishReason: null };
    } else if (format === 'anthropic') {
        if (chunk.type === 'content_block_delta' && chunk.delta) {
            return { text: chunk.delta.text || chunk.delta.thinking || '', finishReason: null };
        }
        if (chunk.type === 'message_delta' && chunk.delta) {
            const sr = chunk.delta.stop_reason || null;
            return { text: '', finishReason: sr === 'max_tokens' ? 'length' : sr };
        }
        /* 若网关将 Claude 转发为 OpenAI choices 形态，同步兼容 */
        if (chunk.choices && chunk.choices[0]) {
            const choice = chunk.choices[0];
            const delta = choice.delta || {};
            return { text: delta.content || delta.text || '', finishReason: choice.finish_reason || null };
        }
        return { text: '', finishReason: null };
    } else {
        if (chunk.choices && chunk.choices[0]) {
            const choice = chunk.choices[0];
            const delta = choice.delta || {};
            let text = '';
            if (delta.content) text += delta.content;
            if (delta.reasoning_content) text += delta.reasoning_content;
            if (delta.text) text += delta.text;
            return { text, finishReason: choice.finish_reason || null };
        }
        return { text: '', finishReason: null };
    }
}

/** 从非流式响应中提取文本 */
/**
 * @param {string} provider
 * @param {any} data
 * @returns {string}
 */
export function extractAIResponseText(provider, data) {
    if (!data) return '';
    const cfg = /** @type {Record<string, any>} */ (AI_PROVIDERS)[provider];
    const format = (cfg && cfg.format) || (provider === 'gemini' ? 'gemini' : (provider === 'anthropic' ? 'anthropic' : 'openai'));
    if (format === 'gemini') {
        const candidate = data.candidates && data.candidates[0];
        if (candidate && candidate.content && candidate.content.parts) {
            return /** @type {any[]} */ (candidate.content.parts).map(p => p.text || '').join('');
        }
        return '';
    } else if (format === 'anthropic') {
        if (Array.isArray(data.content)) {
            return data.content
                .filter((/** @type {any} */ b) => b && b.type === 'text' && b.text)
                .map((/** @type {any} */ b) => b.text)
                .join('');
        }
        if (data.choices && data.choices[0]) {
            const c = data.choices[0];
            return (c.message && c.message.content) || c.text || '';
        }
        return typeof data.content === 'string' ? data.content : '';
    } else {
        if (data.choices && data.choices[0]) {
            const c = data.choices[0];
            return (c.message && c.message.content) || c.text || (c.message && c.message.reasoning_content) || '';
        }
        return (typeof data.content === 'string' ? data.content : '') || data.output || data.result || '';
    }
}

/**
 * 分析歌曲情绪并生成主题
 * @param {string} songTitle - 歌曲标题
 * @param {string} artist - 艺人名
 * @param {string} lyricsText - 歌词文本
 * @param {boolean} forceRefresh - 强制刷新（跳过缓存）
 * @returns {Promise<Object|null>} 主题对象
 */
export async function analyzeSongWithAI(songTitle, artist, lyricsText, forceRefresh) {
    const ai = state.appSettings.ai;
    const provider = ai.provider || 'openai';
    const providerCfg = /** @type {Record<string, any>} */ (AI_PROVIDERS)[provider] || AI_PROVIDERS.openai;
    if (!providerCfg.noAuthRequired && (!ai.apiKey || ai.apiKey.trim().length < 10)) return null;
    if (!songTitle) return null;

    const cacheKey = `${songTitle} - ${artist}`;

    /* 检查内存缓存 */
    if (!forceRefresh && state.aiThemeCache[cacheKey]) {
        logInfo('aiAnalyzer', 'AI 分析命中内存缓存:', cacheKey);
        return state.aiThemeCache[cacheKey];
    }
    /* 检查 IndexedDB 缓存 */
    if (!forceRefresh) {
        const dbCached = await aiCacheGet(cacheKey);
        if (dbCached) {
            state.aiThemeCache[cacheKey] = dbCached;
            logInfo('aiAnalyzer', 'AI 分析命中 IndexedDB 缓存:', cacheKey);
            return dbCached;
        }
    }

    /* 取消正在进行的分析 */
    if (state.isAiAnalyzing) {
        if (!forceRefresh) { logWarn('aiAnalyzer', 'AI 分析进行中，跳过'); return null; }
        if (state.currentAiAbortController) {
            state.currentAiAbortController._manualCancel = true;
            state.currentAiAbortController.abort();
            state.currentAiAbortController = null;
        }
    }
    state.isAiAnalyzing = true;
    eventBus.emit(EVENTS.AI_ANALYSIS_START, { songKey: cacheKey });

    const systemPrompt = buildSystemPrompt({ lyricsText: lyricsText || '' });
    const userPrompt = `请分析这首歌：《${songTitle}》- ${artist}。歌词片段：\n${lyricsText || '(无歌词)'}`;

    const model = ai.model || providerCfg.defaultModel;
    const isReasoningModel = /nemotron|o1|o3|deepseek-r1|reasoning|think/i.test(model);

    const aiReq = buildAIRequest(provider, ai.apiKey, ai.apiBase, ai.model, systemPrompt, userPrompt, true, isReasoningModel);

    const controller = new AbortController();
    state.currentAiAbortController = controller;
    const timeoutId = setTimeout(() => controller.abort(), 90000);

    try {
        const response = await fetch(aiReq.url, {
            method: 'POST',
            headers: aiReq.headers,
            body: aiReq.body,
            signal: controller.signal
        });

        if (!response.ok) {
            const errText = await response.text().catch(() => '');
            throw new Error(`API 返回 ${response.status}: ${errText.substring(0, 200)}`);
        }

        /* ★ 首个字尽快反馈：把自动分析也接到浮动状态面板立即展示，边流边显示；
           推理模型思考阶段无文本块，先用「正在分析…」占位，避免长时间空白 */
        const aiPanel = (typeof document !== 'undefined') ? document.getElementById('aiStatusPanel') : null;
        const aiPanelTitle = (typeof document !== 'undefined') ? document.getElementById('aiStatusPanelTitle') : null;
        const aiPanelDetail = (typeof document !== 'undefined') ? document.getElementById('aiStatusPanelDetail') : null;
        const aiPanelOutput = (typeof document !== 'undefined') ? document.getElementById('aiStatusOutput') : null;
        const aiProgressFill = (typeof document !== 'undefined') ? document.getElementById('aiStatusProgressFill') : null;
        if (aiPanel) {
            if (aiPanelTitle) aiPanelTitle.textContent = t('ai.analyzing', 'AI 正在分析…');
            if (aiPanelDetail) aiPanelDetail.textContent = `《${songTitle}》- ${artist || t('common.unknownArtist', '未知')}`;
            if (aiPanelOutput) aiPanelOutput.textContent = t('ai.generating', '正在生成分析结果…');
            aiPanel.classList.add('visible');
        }
        const _feedProgress = () => {
            if (aiPanelOutput) {
                aiPanelOutput.textContent = content || t('ai.generating', '正在生成分析结果…');
                aiPanelOutput.scrollTop = aiPanelOutput.scrollHeight;
            }
            if (aiProgressFill) {
                const max = isReasoningModel ? 200 : 80;
                aiProgressFill.style.width = Math.min(90, (chunkCount / max) * 100) + '%';
            }
        };

        /* 流式读取 SSE */
        let content = '';
        const reader = /** @type {any} */ (response.body).getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let chunkCount = 0;

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';
            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed || trimmed.startsWith(':') || !trimmed.startsWith('data:')) continue;
                const dataStr = trimmed.slice(5).trim();
                if (dataStr === '[DONE]') continue;
                try {
                    const chunk = JSON.parse(dataStr);
                    const { text: chunkText } = extractAIStreamChunk(provider, chunk);
                    if (chunkText) {
                        content += chunkText;
                        chunkCount++;
                        _feedProgress();
                    }
                } catch (/** @type {any} */ e) { logWarn('aiAnalyzer', 'SSE chunk 解析失败:', e); }
            }
        }

        /* 分析完成后收起浮动面板（若已展示过） */
        if (aiPanel) aiPanel.classList.remove('visible');

        clearTimeout(timeoutId);
        state.currentAiAbortController = null;
        state.isAiAnalyzing = false;

        if (!content.trim()) {
            logWarn('aiAnalyzer', 'AI 返回空内容');
            return null;
        }

        /* 解析 JSON（去除 markdown 代码块标记） */
        let jsonStr = content.trim();
        jsonStr = jsonStr.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
        const themeObj = JSON.parse(jsonStr);
        if (themeObj && Array.isArray(themeObj.emotion_words)) {
            themeObj.emotion_words = enforceEmotionWordQuota(themeObj.emotion_words, lyricsText || '');
        }

        /* 缓存结果 */
        state.aiThemeCache[cacheKey] = themeObj;
        await aiCacheSet(cacheKey, themeObj);

        eventBus.emit(EVENTS.AI_ANALYSIS_DONE, { songKey: cacheKey, theme: themeObj });
        logInfo('aiAnalyzer', 'AI 分析成功:', cacheKey, themeObj);
        return themeObj;

    } catch (/** @type {any} */ err) {
        clearTimeout(timeoutId);
        if (typeof document !== 'undefined') {
            const p = document.getElementById('aiStatusPanel');
            if (p) p.classList.remove('visible');
        }
        state.currentAiAbortController = null;
        state.isAiAnalyzing = false;
        if (err.name === 'AbortError') {
            logInfo('aiAnalyzer', 'AI 分析被取消');
        } else {
            logError('aiAnalyzer', 'AI 分析失败:', err.message);
            eventBus.emit(EVENTS.AI_ANALYSIS_ERROR, { songKey: cacheKey, error: err.message });
        }
        return null;
    }
}

/** 检查并触发 AI 分析（自动模式） */
export async function triggerAiAnalysisIfNeeded() {
    const ai = state.appSettings.ai;
    if (!ai.apiKey || ai.apiKey.trim().length < 5) return;
    if (!state.currentSongData || !state.currentSongData.title) return;

    const lyricsText = getLyricsTextForAI();
    const themeObj = await analyzeSongWithAI(
        state.currentSongData.title,
        state.currentSongData.artist || '未知',
        lyricsText,
        false
    );
    if (themeObj) {
        applyAITheme(themeObj);
    }
}

/**
 * 根据歌词实际有效内容长度动态计算 emotion_words 合理配额。
 * 纯音乐提示（如“纯音乐 请欣赏”）/ 无实质歌词 / 极短样本不再强行索要 20~40 个词，
 * 避免短句被拆得五颜六色。
 * @param {string|Array<any>} [lyricsInput]
 * @returns {{min:number, max:number, tier:string, effectiveChars:number, effectiveLineCount:number}}
 */
export function computeEmotionWordQuota(lyricsInput) {
    /** @type {string[]} */
    let rawLines = [];
    if (Array.isArray(lyricsInput)) {
        rawLines = lyricsInput.map(l => String((l && (l.original || l.text)) || ''));
    } else if (typeof lyricsInput === 'string') {
        rawLines = lyricsInput.split(/\r?\n/);
    }
    const INSTRUMENTAL_NOTICE_RE = /^(?:(?:此歌曲为)?(?:没有填词的)?纯音乐(?:[,，、\s]*(?:请|请您)?欣赏)?|纯音乐[,，、\s]*(?:请|请您)?欣赏|(?:please\s+)?enjoy(?:\s+the)?\s+instrumental|instrumental(?:\s+only|\s+music)?|no\s+lyrics?|interlude|music|间奏|尾奏|前奏|伴奏|无人声|暂无歌词|无歌词)[!！.。♪♫\s]*$/iu;
    const CREDIT_PREFIX_RE = /^(?:作词|作曲|编曲|词|曲|编|制作人?|监制|混音|母带|录音|出品人?|发行|版权|和声|配唱|吉他|贝斯|钢琴|弦乐|企划|策划|统筹|文案|翻译|原唱|翻唱|演唱|歌手|后期|OP|SP)\s*[:：]/iu;

    let cjkChars = 0;
    let latinWords = 0;
    let effectiveLineCount = 0;

    for (const raw of rawLines) {
        const cleaned = String(raw || '')
            .replace(/^L\d+\s+/u, '')
            .replace(/^\[\d+ms\](?:★\[CHORUS\]|[★◆])?\s*/u, '')
            .replace(/^★\[CHORUS\]\s*/u, '')
            .replace(/\[\d{1,3}:\d{2}(?:\.\d{1,3})?\]/g, '')
            .replace(/[(（](?:无歌词|no\s*lyrics?)[)）]/giu, '')
            .trim();
        if (!cleaned) continue;
        if (INSTRUMENTAL_NOTICE_RE.test(cleaned)) continue;
        if (CREDIT_PREFIX_RE.test(cleaned)) continue;
        if (/^[♪♫★☆.\-·—~～…\s]+$/u.test(cleaned)) continue;

        const cjkMatches = cleaned.match(/[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/gu);
        const nonCjk = cleaned.replace(/[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/gu, ' ');
        const wordMatches = nonCjk.match(/[A-Za-z0-9\u00C0-\u024F\u0400-\u04FF]+(?:['’-][A-Za-z0-9\u00C0-\u024F\u0400-\u04FF]+)*/gu);
        const lineCjk = cjkMatches ? cjkMatches.length : 0;
        const lineLatin = wordMatches ? wordMatches.length : 0;
        if (lineCjk + lineLatin === 0) continue;

        cjkChars += lineCjk;
        latinWords += lineLatin;
        effectiveLineCount += 1;
    }

    const effectiveChars = cjkChars + latinWords * 2;
    if (effectiveLineCount === 0 || effectiveChars < 15) {
        return { min: 0, max: 0, tier: 'none', effectiveChars, effectiveLineCount };
    }
    if (effectiveChars < 60) {
        const max = Math.max(1, Math.min(4, Math.floor(effectiveChars / 15)));
        return { min: 1, max, tier: 'micro', effectiveChars, effectiveLineCount };
    }
    if (effectiveChars < 150) {
        const max = Math.max(3, Math.min(8, Math.round(effectiveChars / 18)));
        return { min: Math.min(3, max), max, tier: 'short', effectiveChars, effectiveLineCount };
    }
    if (effectiveChars < 300) {
        const max = Math.max(8, Math.min(16, Math.round(effectiveChars / 18)));
        return { min: 6, max, tier: 'medium', effectiveChars, effectiveLineCount };
    }
    if (effectiveChars < 600) {
        const max = Math.max(14, Math.min(26, Math.round(effectiveChars / 22)));
        return { min: 12, max, tier: 'standard', effectiveChars, effectiveLineCount };
    }
    return { min: 18, max: 36, tier: 'long', effectiveChars, effectiveLineCount };
}

/**
 * 按歌词长度配额对 AI 返回/缓存的 emotion_words 做后端兜底裁切与纯音乐过滤。
 * @param {Array<any>} words
 * @param {string|Array<any>|undefined} lyricsInput
 * @returns {Array<any>}
 */
export function enforceEmotionWordQuota(words, lyricsInput) {
    if (!Array.isArray(words)) return [];
    if (lyricsInput === undefined) return words;
    const quota = computeEmotionWordQuota(lyricsInput);
    if (quota.max === 0) return [];

    const NOTICE_WORD_RE = /^(?:纯音乐|请欣赏|请您欣赏|欣赏|无歌词|暂无歌词|music|instrumental)$/iu;
    const out = [];
    let usedChars = 0;
    const shortCharBudget = quota.effectiveChars < 120
        ? Math.max(4, Math.floor(quota.effectiveChars * 0.45))
        : Infinity;

    for (const item of words) {
        if (!item || !item.word) continue;
        const w = String(item.word).trim();
        if (!w) continue;
        if ((quota.tier === 'micro' || quota.tier === 'short') && NOTICE_WORD_RE.test(w)) continue;
        const unitLen = /[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/u.test(w) ? w.length : 2;
        if (out.length >= 1 && usedChars + unitLen > shortCharBudget) continue;
        out.push(item);
        usedChars += unitLen;
        if (out.length >= quota.max) break;
    }
    return out;
}

/**
 * 构建动态 emotion_words 数量要求说明。
 * @param {any} opts
 * @returns {string}
 */
function buildEmotionQuotaLine(opts) {
    if (!opts || opts.lyricsText === undefined) {
        return '- 数量必须根据歌词实际长度动态克制选取（常规长度建议 10～30 个，短歌 2～8 个；若为纯音乐/“纯音乐 请欣赏”或无实质歌词必须返回空数组 []；必须是歌词中出现的原文，去掉 L 行号前缀和时间标记，与歌词文字完全一致）';
    }
    const q = computeEmotionWordQuota(opts.lyricsText);
    if (q.max === 0) {
        return '- 【重要】本曲为纯音乐或无实质歌词内容（例如仅“纯音乐 请欣赏”等提示），"emotion_words" 必须返回空数组 []，严禁对提示文字拆分选词或强行凑数';
    }
    return `- 数量必须严格按当前歌词长度克制选取（本曲有效歌词约 ${q.effectiveChars} 单位 / ${q.effectiveLineCount} 行）：返回 ${q.min}～${q.max} 个最核心的情感词即可，宁缺毋滥，不要为凑数拆分无关字词（必须是歌词中出现的原文，去掉 L 行号前缀和时间标记，与歌词文字完全一致）`;
}

/**
 * ★ 统一的 AI 分析系统提示词（唯一权威版本）
 * 供 aiAnalyzer.analyzeSongWithAI（旧单请求路径）使用。
 * ★ 排版分页（line_analyses）已改为程序化本地生成（proceduralLayout.js，
 *   folia 作者方案：文字测量 + 二维搜索，效果与稳定性远好于让 LLM 猜），
 *   因此本提示词只要求情绪主题与情感词，输出量小、几乎不会截断。
 *
 * @param {any} [opts]
 *   `opts.chorusInfo`：额外注入的高潮时间轴提示片段（构建方在外部拼好）
 *   `opts.lyricsText`：歌词文本（用于按长度计算情感词合理配额）
 */
export function buildSystemPrompt(opts = {}) {
    const chorusInfo = (opts && opts.chorusInfo) ? opts.chorusInfo : '';
    const quotaLine = buildEmotionQuotaLine(opts);
    return `
你是一个专业的音乐情绪视觉设计师。请分析以下歌曲的标题、艺人名和歌词片段，提取其核心情绪氛围，生成一套适合Web播放器的视觉参数。

歌词格式说明（如有逐字歌词）：
- 每行前缀 L行号 [时长ms] 表示该行演唱时长（毫秒），时长越长越可能是高潮/副歌部分
- ★ 标记表示长时行（>3秒），通常是高潮/副歌，请重点关注这些行的情感
- ◆ 标记表示中等时长行（1.5-3秒），可能是过渡或情绪铺垫
- 无标记行时长较短，通常是引子或间奏${chorusInfo}

请直接返回一个JSON对象，不要包含任何其他文字、不要用markdown代码块包裹。JSON格式如下：
{
    "mood": "情绪关键词（如：梦幻、忧郁、热烈、赛博朋克）",
    "description": "主题描述（中文，15-30个字，第一人称听众视角的文学性意识流句子）",
    "primary_color": "主色调十六进制代码（低饱和高级感，S≤0.75，如：#B8867D）",
    "secondary_color": "辅助色十六进制代码（与主色同色系或邻近色，如：#7D9BB8）",
    "lyric_tint": "高亮主歌词微染色基色（结合封面与歌曲情绪的低饱和雅致色，用于极淡晕染黑/白主歌词，如：#8FA8B8）",
    "text_shadow": "文字阴影强度（low, medium, high）",
    "animation_speed": "动画速度系数（0.8-1.5，1.0为正常速度，<1.0为慢速，>1.0为快速）",
    "background_blur": "背景模糊半径（如：40px, 60px, 80px）",
    "lyrics_blur": "非高亮歌词的模糊程度（如：2px, 4px, 6px）",
    "animation_style": "推荐动画风格（breathing 呼吸, floating 上浮, glitch 故障, smooth 平滑, flyin 飞入与渐显）",
    "pv_theme": {
        "preset": "PV风格预设（dream, anime, cyber 或 minimal）",
        "geometry_style": "几何构图风格（boxes, connected_nodes, arcs_circles, diamond 或 doodles）",
        "focal_keywords": ["核心重点大字1", "核心重点大字2"]
    },
    "emotion_words": [
        {"word": "歌词中富有感情色彩的词语", "color": "#8FA8B8", "color_end": "#A79FC9", "emotion": "情感类型", "line": 0}
    ]
}

▌ emotion_words 要求：
${quotaLine}
- 优先从 ★ 标记的高潮行与【高潮时间轴】范围内选取
- 同一个词只需出现一次（着色会覆盖全文匹配处），不要重复
- 每个词分配能反映其情感的十六进制颜色，整组必须像一套精心调配的高级色板，而非随机荧光色：
  · 饱和度不超过 75%（S≤0.75），带一点灰度更高级；严禁高饱和荧光纯色（如 #FF0000、#00FF00）
  · 亮度落在 52%~80%（深色背景上清晰可读，又不刺眼）
  · 以 primary_color 为锚，整组走同色系/邻近色加少量互补点缀，色相两两间隔至少 28°，避免一堆几乎相同的颜色
  · 情感靠色相与冷暖倾向表达（悲伤→冷蓝灰、热情→暖红棕、希望→明亮黄绿），但都用降饱和的雅致版本
  · 可为每个词提供同色系丝绒渐变终点 color_end（相对 color 色相微偏控制在 8°~18° 内，主要靠明度强弱拉开光泽感，严禁蓝→橙/粉→绿等跨色相彩虹撞色）
  · 低饱和高级感示例：忧郁 #8FA8B8、炽热 #C98A7D、希望 #B8C98A、梦幻 #A79FC9
- line 字段填该词首次出现的行号（仅作定位参考）
- 不要选虚词（the/a/an/to/me/and/of/in/on/的/了/是/在）
- 拉丁文：每个 word 必须是完整独立单词，不得含空格/标点/撇号/连字符；短语应拆成多个条目
- 中文：可以是单个字或 2-4 字词组，不得含标点
`;
}

/**
 * ★ 两阶段 AI 分析 —— 情绪路提示词（唯一保留的 LLM 请求）。
 * 排版路（原 buildLayoutSystemPrompt + 第二路请求）已由 proceduralLayout.js
 * 程序化生成取代：分页/对齐/换行走「文字测量 + 二维搜索」，情绪能量由
 * 词典投票 + 副歌区间/BPM 调制——无需 LLM，且 group_indices 与隧道引擎
 * 词块精确对齐（同一分词管线），效果远好于让模型猜索引。
 * @param {any} [opts]
 * @returns {string}
 */
export function buildEmotionSystemPrompt(opts = {}) {
    const chorusInfo = (opts && opts.chorusInfo) ? opts.chorusInfo : '';
    const quotaLine = buildEmotionQuotaLine(opts);
    return `
你是一个专业的音乐情绪视觉设计师。请分析以下歌曲的标题、艺人名和歌词片段，提取其核心情绪氛围，生成一套适合Web播放器的视觉参数和情感词着色。

歌词格式说明（如有逐字歌词）：
- 每行前缀 L行号 [时长ms] 表示该行演唱时长（毫秒），时长越长越可能是高潮/副歌部分
- ★ 标记表示长时行（>3秒），通常是高潮/副歌，请重点关注这些行的情感
- ◆ 标记表示中等时长行（1.5-3秒），可能是过渡或情绪铺垫
- 无标记行时长较短，通常是引子或间奏${chorusInfo}

请直接返回一个JSON对象，不要包含任何其他文字、不要用markdown代码块包裹。JSON格式如下：
{
    "mood": "情绪关键词（如：梦幻、忧郁、热烈、赛博朋克）",
    "description": "主题描述（中文，15-30个字，第一人称听众视角的文学性意识流句子）",
    "primary_color": "主色调十六进制代码（低饱和高级感，S≤0.75，如：#B8867D）",
    "secondary_color": "辅助色十六进制代码（与主色同色系或邻近色，如：#7D9BB8）",
    "lyric_tint": "高亮主歌词微染色基色（结合封面与歌曲情绪的低饱和雅致色，用于极淡晕染黑/白主歌词，如：#8FA8B8）",
    "text_shadow": "文字阴影强度（low, medium, high）",
    "animation_speed": "动画速度系数（0.8-1.5，1.0为正常速度，<1.0为慢速，>1.0为快速）",
    "background_blur": "背景模糊半径（如：40px, 60px, 80px）",
    "lyrics_blur": "非高亮歌词的模糊程度（如：2px, 4px, 6px）",
    "animation_style": "推荐动画风格（breathing 呼吸, floating 上浮, glitch 故障, smooth 平滑, flyin 飞入与渐显）",
    "pv_theme": {
        "preset": "PV风格预设（dream, anime, cyber 或 minimal）",
        "geometry_style": "几何构图风格（boxes, connected_nodes, arcs_circles, diamond 或 doodles）",
        "focal_keywords": ["核心重点大字1", "核心重点大字2"]
    },
    "emotion_words": [
        {"word": "歌词中富有感情色彩的词语", "color": "#8FA8B8", "color_end": "#A79FC9", "emotion": "情感类型", "line": 0}
    ]
}

▌ emotion_words 要求：
${quotaLine}
- 优先从 ★ 标记的高潮行与【高潮时间轴】范围内选取
- 同一个词只需出现一次（着色会覆盖全文匹配处），不要重复
- 每个词分配能反映其情感的十六进制颜色，整组必须像一套精心调配的高级色板，而非随机荧光色：
  · 饱和度不超过 75%（S≤0.75），带一点灰度更高级；严禁高饱和荧光纯色（如 #FF0000、#00FF00）
  · 亮度落在 52%~80%（深色背景上清晰可读，又不刺眼）
  · 以 primary_color 为锚，整组走同色系/邻近色加少量互补点缀，色相两两间隔至少 28°，避免一堆几乎相同的颜色
  · 情感靠色相与冷暖倾向表达（悲伤→冷蓝灰、热情→暖红棕、希望→明亮黄绿），但都用降饱和的雅致版本
  · 可为每个词提供同色系丝绒渐变终点 color_end（相对 color 色相微偏控制在 8°~18° 内，主要靠明度强弱拉开光泽感，严禁蓝→橙/粉→绿等跨色相彩虹撞色）
  · 低饱和高级感示例：忧郁 #8FA8B8、炽热 #C98A7D、希望 #B8C98A、梦幻 #A79FC9
- line 字段填该词首次出现的行号（仅作定位参考）
- 不要选虚词（the/a/an/to/me/and/of/in/on/的/了/是/在）
- 拉丁文：每个 word 必须是完整独立单词，不得含空格/标点/撇号/连字符；短语应拆成多个条目
- 中文：可以是单个字或 2-4 字词组，不得含标点
`;
}

const AIAnalyzer = {
    getLyricsTextForAI,
    buildAIRequest,
    extractAIStreamChunk,
    extractAIResponseText,
    buildSystemPrompt,
    buildEmotionSystemPrompt,
    computeEmotionWordQuota,
    enforceEmotionWordQuota
};

if (typeof window !== 'undefined') {
    window.AIAnalyzer = AIAnalyzer;
}

export default AIAnalyzer;