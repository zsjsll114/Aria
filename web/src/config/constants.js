/** config/constants.js — 全局常量 & Storage Keys */

// API 接口
export const API_BASE = 'https://api.vkeys.cn/v2/music';
export const OIAPI_LYRIC_BASE = 'https://www.oiapi.net/api/QQMusicLyric';

// Storage Keys
export const FAV_STORAGE_KEY = 'lyrics_player_favorites';
export const PLAYLIST_STORAGE_KEY = 'lyrics_player_playlists';
export const SETTINGS_STORAGE_KEY = 'lyrics_player_settings';
export const VOLUME_STORAGE_KEY = 'aria_last_volume';
export const VOLUME_TS_STORAGE_KEY = 'aria_last_volume_ts';
export const EQ_STORAGE_KEY = 'lyrics_player_eq';
export const PERF_STORAGE_KEY = 'lyrics_player_performance';

// 均衡器
export const EQ_BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_LABELS = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
export const EQ_PRESETS = {
    '默认':   [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    '流行':   [-1, 2, 4, 4, 1, -1, -1, -1, 1, 2],
    '摇滚':   [5, 3, -1, -2, -1, 2, 4, 5, 5, 5],
    '爵士':   [3, 2, 1, 2, -1, -1, 0, 1, 2, 3],
    '古典':   [4, 3, 2, 0, -1, -1, 0, 2, 3, 4],
    '电子':   [5, 4, 1, 0, -2, 2, 1, 1, 4, 5],
    '轻音乐': [2, 1, 0, -1, -1, 1, 2, 2, 1, 0],
    '人声':   [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1],
    '重低音': [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
    '金属':   [4, 3, 0, -2, -3, -1, 2, 4, 5, 5]
};

// 歌词虚拟滚动
export const LYRICS_VIRTUAL_SCROLL = {
    enabled: true,
    renderRange: 25,
    lineHeight: 60
};

// AI IndexedDB
export const AI_DB_NAME = 'LyricsPlayerDB';
// ★ v4：aiCache.js 成为该库唯一属主，upgrade 幂等补齐 aiThemeCache+chorusCache 双 store。
//   v3 时代曾出现「双 getAiDb 竞争建库导致 chorusCache 缺失」——提升版本强制触发 onupgradeneeded，
//   让存量（可能缺 store 的）库就地补齐，避免运行时 db.transaction('chorusCache') 抛 NotFoundError。
// ★ v5：新增 wordTimingCache store（频谱逐字对齐结果缓存），同样靠提升版本让存量库就地补齐。
// ★ v6：新增 automixCache store（Automix 轨道分析结果，core/automix/analyzer.js），同上。
export const AI_DB_VERSION = 6;
export const AI_STORE_NAME = 'aiThemeCache';

// 字体 IndexedDB
export const FONT_DB_NAME = 'lyrics_player_fonts';
export const FONT_STORE = 'fonts';

// AI API Providers
export const AI_API_DEFAULT_BASE = 'https://api.openai.com/v1';
export const AI_PROVIDERS = {
    openai: {
        name: 'OpenAI',
        label: 'OpenAI 官方/兼容',
        format: 'openai',
        defaultBase: 'https://api.openai.com/v1',
        defaultModel: 'gpt-4o-mini',
        models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1', 'o4-mini'],
        keyPlaceholder: 'sk-...',
        baseDesc: 'OpenAI API 地址',
        modelDesc: '推荐 gpt-4o-mini，极速、准确且性价比极高'
    },
    anthropic: {
        name: 'Anthropic (Claude)',
        label: 'Anthropic (Claude)',
        format: 'anthropic',
        defaultBase: 'https://api.anthropic.com/v1',
        defaultModel: 'claude-sonnet-4-20250514',
        models: ['claude-sonnet-4-20250514', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest', 'claude-3-5-sonnet-20241022'],
        keyPlaceholder: 'sk-ant-...',
        baseDesc: 'Anthropic Messages API 地址（原生协议 /v1/messages）',
        modelDesc: '推荐 claude-sonnet-4-20250514 / claude-3-5-haiku-latest'
    },
    gemini: {
        name: 'Google Gemini',
        label: 'Google Gemini',
        format: 'gemini',
        defaultBase: 'https://zsjsll-cf.de5.net',
        defaultModel: 'gemini-3.5-flash-lite',
        models: ['gemini-3.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
        keyPlaceholder: 'AIza...',
        baseDesc: 'Gemini API 代理或官方接口（默认反代: https://zsjsll-cf.de5.net）',
        modelDesc: '推荐 gemini-3.5-flash-lite，生成效果佳，速度快'
    },
    deepseek: {
        name: 'DeepSeek (深度求索)',
        label: 'DeepSeek (深度求索)',
        format: 'openai',
        defaultBase: 'https://api.deepseek.com',
        defaultModel: 'deepseek-chat',
        models: ['deepseek-chat', 'deepseek-reasoner'],
        keyPlaceholder: 'sk-...',
        baseDesc: 'DeepSeek 官方 API 地址（留空默认官方）',
        modelDesc: '推荐 deepseek-chat (V3)，中文歌词理解极强'
    },
    openrouter: {
        name: 'OpenRouter 聚合网关',
        label: 'OpenRouter 聚合网关',
        format: 'openai',
        defaultBase: 'https://openrouter.ai/api/v1',
        defaultModel: 'google/gemini-2.0-flash-exp:free',
        models: [
            'google/gemini-2.0-flash-exp:free',
            'anthropic/claude-sonnet-4',
            'openai/gpt-4o-mini',
            'deepseek/deepseek-r1',
            'deepseek/deepseek-chat',
            'meta-llama/llama-3.3-70b-instruct'
        ],
        keyPlaceholder: 'sk-or-v1-...',
        baseDesc: 'OpenRouter 全球模型聚合网关',
        modelDesc: '支持多种免费与付费前沿模型统一调用'
    },
    siliconflow: {
        name: '硅基流动 (SiliconFlow)',
        label: '硅基流动 (SiliconFlow)',
        format: 'openai',
        defaultBase: 'https://api.siliconflow.cn/v1',
        defaultModel: 'Qwen/Qwen2.5-72B-Instruct',
        models: ['Qwen/Qwen2.5-72B-Instruct', 'deepseek-ai/DeepSeek-V3', 'deepseek-ai/DeepSeek-R1', 'Pro/deepseek-ai/DeepSeek-V3'],
        keyPlaceholder: 'sk-...',
        baseDesc: '硅基流动国内 API 网关（api.siliconflow.cn/v1）',
        modelDesc: '支持 Qwen / DeepSeek 等开源模型国内直连'
    },
    'siliconflow-intl': {
        name: 'SiliconFlow (国际版)',
        label: 'SiliconFlow (国际版)',
        format: 'openai',
        defaultBase: 'https://api.siliconflow.com/v1',
        defaultModel: 'Qwen/Qwen2.5-72B-Instruct',
        models: ['Qwen/Qwen2.5-72B-Instruct', 'deepseek-ai/DeepSeek-V3', 'deepseek-ai/DeepSeek-R1'],
        keyPlaceholder: 'sk-...',
        baseDesc: 'SiliconFlow 国际节点（api.siliconflow.com/v1）',
        modelDesc: '推荐 Qwen2.5-72B-Instruct / DeepSeek-V3'
    },
    moonshot: {
        name: 'Moonshot AI (Kimi)',
        label: 'Moonshot AI (Kimi)',
        format: 'openai',
        defaultBase: 'https://api.moonshot.cn/v1',
        defaultModel: 'moonshot-v1-8k',
        models: ['moonshot-v1-8k', 'kimi-k2-0711-preview', 'kimi-latest'],
        keyPlaceholder: 'sk-...',
        baseDesc: '月之暗面 Kimi 开放平台接口（api.moonshot.cn/v1）',
        modelDesc: '推荐 moonshot-v1-8k 或 kimi-latest，长上下文稳健'
    },
    volcengine: {
        name: '火山方舟 (豆包 Ark)',
        label: '火山方舟 (豆包 Ark)',
        format: 'openai',
        defaultBase: 'https://ark.cn-beijing.volces.com/api/v3',
        defaultModel: 'doubao-1-5-pro-32k-250115',
        models: ['doubao-1-5-pro-32k-250115', 'deepseek-v3-250324', 'deepseek-r1-250120'],
        keyPlaceholder: 'xxxxxxxx-...',
        baseDesc: '字节跳动火山方舟 Ark 兼容地址（/api/v3）',
        modelDesc: '填写模型 ID 或接入点 ep-...，国内高速推理'
    },
    'z-ai': {
        name: '智谱 AI (GLM / Z-AI)',
        label: '智谱 AI (GLM / Z-AI)',
        format: 'openai',
        defaultBase: 'https://open.bigmodel.cn/api/paas/v4',
        defaultModel: 'glm-4-flash',
        models: ['glm-4-flash', 'glm-4-plus', 'glm-4-air', 'glm-4-long'],
        keyPlaceholder: 'xxx.yyy...',
        baseDesc: '智谱开放平台 API 地址',
        modelDesc: '推荐 glm-4-flash，免费调用且速度极快'
    },
    aliyun: {
        name: '阿里云百炼 (通义千问)',
        label: '阿里云百炼 (通义千问)',
        format: 'openai',
        defaultBase: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        defaultModel: 'qwen-plus',
        models: ['qwen-plus', 'qwen-turbo', 'qwen-max', 'qwen2.5-72b-instruct'],
        keyPlaceholder: 'sk-...',
        baseDesc: '阿里云百炼 DashScope 兼容接口地址',
        modelDesc: '推荐 qwen-plus，中文文学与歌词情绪分析极佳'
    },
    minimax: {
        name: 'MiniMax / 海螺',
        label: 'MiniMax / 海螺',
        format: 'openai',
        defaultBase: 'https://api.minimax.chat/v1',
        defaultModel: 'MiniMax-Text-01',
        models: ['MiniMax-Text-01', 'MiniMax-M1', 'abab6.5s-chat'],
        keyPlaceholder: 'eyJhbG...',
        baseDesc: 'MiniMax 官方开放平台 API 接口',
        modelDesc: '推荐 MiniMax-Text-01，大语言模型理解力强'
    },
    hunyuan: {
        name: '腾讯混元 (Hunyuan)',
        label: '腾讯混元 (Hunyuan)',
        format: 'openai',
        defaultBase: 'https://api.hunyuan.cloud.tencent.com/v1',
        defaultModel: 'hunyuan-standard',
        models: ['hunyuan-standard', 'hunyuan-turbos-latest', 'hunyuan-pro', 'hunyuan-lite'],
        keyPlaceholder: 'sk-...',
        baseDesc: '腾讯混元大模型兼容接口地址',
        modelDesc: '推荐 hunyuan-standard，响应稳定速度快'
    },
    qianfan: {
        name: '百度千帆 (Qianfan)',
        label: '百度千帆 (Qianfan)',
        format: 'openai',
        defaultBase: 'https://qianfan.baidubce.com/v2',
        defaultModel: 'ernie-4.5-8k-preview',
        models: ['ernie-4.5-8k-preview', 'deepseek-v3', 'deepseek-r1'],
        keyPlaceholder: 'bce-v3/...',
        baseDesc: '百度智能云千帆 V2 接口（qianfan.baidubce.com/v2）',
        modelDesc: '支持文心 ERNIE 与千帆托管开源模型'
    },
    stepfun: {
        name: '阶跃星辰 (StepFun)',
        label: '阶跃星辰 (StepFun)',
        format: 'openai',
        defaultBase: 'https://api.stepfun.com/v1',
        defaultModel: 'step-2-mini',
        models: ['step-2-mini', 'step-1-8k', 'step-2-16k'],
        keyPlaceholder: 'sk-...',
        baseDesc: '阶跃星辰开放平台 API 地址',
        modelDesc: '推荐 step-2-mini，中文文艺与结构化输出稳定'
    },
    xai: {
        name: 'xAI (Grok)',
        label: 'xAI (Grok)',
        format: 'openai',
        defaultBase: 'https://api.x.ai/v1',
        defaultModel: 'grok-3-mini',
        models: ['grok-3-mini', 'grok-3', 'grok-2-latest'],
        keyPlaceholder: 'xai-...',
        baseDesc: 'xAI 官方兼容接口（api.x.ai/v1）',
        modelDesc: '推荐 grok-3-mini，速度快且遵循 JSON 格式稳'
    },
    groq: {
        name: 'Groq',
        label: 'Groq 极速推理',
        format: 'openai',
        defaultBase: 'https://api.groq.com/openai/v1',
        defaultModel: 'llama-3.3-70b-versatile',
        models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'deepseek-r1-distill-llama-70b'],
        keyPlaceholder: 'gsk_...',
        baseDesc: 'Groq LPU 极速推理 API 地址',
        modelDesc: '推荐 llama-3.3-70b-versatile，百 token/s 级响应'
    },
    mistral: {
        name: 'Mistral AI',
        label: 'Mistral AI',
        format: 'openai',
        defaultBase: 'https://api.mistral.ai/v1',
        defaultModel: 'mistral-small-latest',
        models: ['mistral-small-latest', 'mistral-large-latest', 'codestral-latest'],
        keyPlaceholder: '...',
        baseDesc: 'Mistral AI 官方平台接口（api.mistral.ai/v1）',
        modelDesc: '推荐 mistral-small-latest / mistral-large-latest'
    },
    together: {
        name: 'Together AI',
        label: 'Together AI',
        format: 'openai',
        defaultBase: 'https://api.together.xyz/v1',
        defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
        models: ['meta-llama/Llama-3.3-70B-Instruct-Turbo', 'deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct-Turbo'],
        keyPlaceholder: 'tgp_v1_...',
        baseDesc: 'Together AI 开源模型云网关',
        modelDesc: '推荐 Llama-3.3-70B-Instruct-Turbo'
    },
    fireworks: {
        name: 'Fireworks AI',
        label: 'Fireworks AI',
        format: 'openai',
        defaultBase: 'https://api.fireworks.ai/inference/v1',
        defaultModel: 'accounts/fireworks/models/llama-v3p3-70b-instruct',
        models: ['accounts/fireworks/models/llama-v3p3-70b-instruct', 'accounts/fireworks/models/deepseek-v3'],
        keyPlaceholder: 'fw_...',
        baseDesc: 'Fireworks AI 推理 API 地址',
        modelDesc: '高吞吐低延迟开源大模型推理平台'
    },
    cerebras: {
        name: 'Cerebras',
        label: 'Cerebras 极速',
        format: 'openai',
        defaultBase: 'https://api.cerebras.ai/v1',
        defaultModel: 'llama-3.3-70b',
        models: ['llama-3.3-70b', 'llama3.1-8b', 'qwen-3-32b'],
        keyPlaceholder: 'csk-...',
        baseDesc: 'Cerebras Cloud API 地址',
        modelDesc: '推荐 llama-3.3-70b，超高吐字速度'
    },
    cohere: {
        name: 'Cohere',
        label: 'Cohere',
        format: 'openai',
        defaultBase: 'https://api.cohere.ai/compatibility/v1',
        defaultModel: 'command-a-03-2025',
        models: ['command-a-03-2025', 'command-r-plus-08-2024'],
        keyPlaceholder: '...',
        baseDesc: 'Cohere OpenAI 兼容网关（compatibility/v1）',
        modelDesc: '推荐 command-a-03-2025，多语言语义优秀'
    },
    perplexity: {
        name: 'Perplexity',
        label: 'Perplexity (Sonar)',
        format: 'openai',
        defaultBase: 'https://api.perplexity.ai',
        defaultModel: 'sonar',
        models: ['sonar', 'sonar-pro', 'sonar-reasoning'],
        keyPlaceholder: 'pplx-...',
        baseDesc: 'Perplexity 官方 Sonar 接口',
        modelDesc: '支持在线检索与歌词背景理解'
    },
    nvidia: {
        name: 'NVIDIA NIM',
        label: 'NVIDIA NIM',
        format: 'openai',
        defaultBase: 'https://integrate.api.nvidia.com/v1',
        defaultModel: 'meta/llama-3.3-70b-instruct',
        models: [
            'meta/llama-3.3-70b-instruct',
            'deepseek-ai/deepseek-r1',
            'nvidia/llama-3.1-nemotron-70b-instruct',
            'mistralai/mistral-large-2-instruct'
        ],
        keyPlaceholder: 'nvapi-...',
        baseDesc: 'NVIDIA NIM 大模型托管接口',
        modelDesc: 'NVIDIA 官方开源模型推理加速'
    },
    huggingface: {
        name: 'Hugging Face Router',
        label: 'Hugging Face 网关',
        format: 'openai',
        defaultBase: 'https://router.huggingface.co/v1',
        defaultModel: 'Qwen/Qwen2.5-72B-Instruct',
        models: ['Qwen/Qwen2.5-72B-Instruct', 'meta-llama/Llama-3.3-70B-Instruct'],
        keyPlaceholder: 'hf_...',
        baseDesc: 'Hugging Face Inference Providers 统一网关',
        modelDesc: '推荐 Qwen2.5-72B-Instruct'
    },
    vercel: {
        name: 'Vercel AI Gateway',
        label: 'Vercel AI 网关',
        format: 'openai',
        defaultBase: 'https://ai-gateway.vercel.sh/v1',
        defaultModel: 'anthropic/claude-sonnet-4',
        models: ['anthropic/claude-sonnet-4', 'openai/gpt-4o-mini', 'google/gemini-2.5-flash'],
        keyPlaceholder: 'vck_...',
        baseDesc: 'Vercel AI Gateway 统一多模型路由',
        modelDesc: '按 provider/model 格式路由多厂商模型'
    },
    cloudflare: {
        name: 'Cloudflare AI Gateway',
        label: 'Cloudflare AI 网关',
        format: 'openai',
        defaultBase: 'https://gateway.ai.cloudflare.com/v1/{account_id}/{gateway_id}/compat',
        defaultModel: 'google-ai-studio/gemini-2.5-flash',
        models: ['google-ai-studio/gemini-2.5-flash', 'openai/gpt-4o-mini', 'anthropic/claude-sonnet-4'],
        keyPlaceholder: '...',
        baseDesc: '请将 {account_id}/{gateway_id} 替换为你的 Cloudflare 网关路径',
        modelDesc: '通过 Unified Compat Endpoint 统一路由上游模型'
    },
    aihubmix: {
        name: 'AiHubMix 聚合网关',
        label: 'AiHubMix 聚合网关',
        format: 'openai',
        defaultBase: 'https://aihubmix.com/v1',
        defaultModel: 'gpt-4o-mini',
        models: ['gpt-4o-mini', 'claude-sonnet-4-20250514', 'gemini-2.5-flash', 'deepseek-chat'],
        keyPlaceholder: 'sk-...',
        baseDesc: 'AiHubMix 多模型一站式聚合网关（aihubmix.com/v1）',
        modelDesc: '国内可直连调用 OpenAI / Claude / Gemini / DeepSeek'
    },
    '302ai': {
        name: '302.AI 聚合网关',
        label: '302.AI 聚合网关',
        format: 'openai',
        defaultBase: 'https://api.302.ai/v1',
        defaultModel: 'gpt-4o-mini',
        models: ['gpt-4o-mini', 'claude-sonnet-4-20250514', 'gemini-2.5-flash', 'deepseek-chat'],
        keyPlaceholder: 'sk-...',
        baseDesc: '302.AI 企业级按需聚合网关（api.302.ai/v1）',
        modelDesc: '支持全球主流商业与开源大模型按量计费'
    },
    ollama: {
        name: 'Ollama (本地运行)',
        label: 'Ollama (本地模型)',
        format: 'openai',
        noAuthRequired: true,
        defaultBase: 'http://localhost:11434/v1',
        defaultModel: 'qwen2.5:7b',
        models: ['qwen2.5:7b', 'llama3.2', 'deepseek-r1:8b'],
        keyPlaceholder: 'ollama (本地运行通常留空或填 ollama)',
        baseDesc: '本地 Ollama 服务（默认 http://localhost:11434/v1）',
        modelDesc: '填写本地已 pull 的模型名（无需联网与密钥）'
    },
    lmstudio: {
        name: 'LM Studio (本地运行)',
        label: 'LM Studio (本地模型)',
        format: 'openai',
        noAuthRequired: true,
        defaultBase: 'http://localhost:1234/v1',
        defaultModel: 'local-model',
        models: ['local-model', 'qwen2.5-7b-instruct'],
        keyPlaceholder: 'lm-studio (本地运行通常留空或任意填)',
        baseDesc: '本地 LM Studio Local Server（默认 1234 端口）',
        modelDesc: '与 LM Studio 已加载模型标识保持一致'
    },
    custom: {
        name: '自定义 (OpenAI 兼容)',
        label: '自定义 (OpenAI 兼容)',
        format: 'openai',
        defaultBase: 'https://api.openai.com/v1',
        defaultModel: 'gpt-4o-mini',
        models: ['gpt-4o-mini', 'gpt-4o', 'claude-3-5-sonnet-20241022', 'deepseek-chat'],
        keyPlaceholder: 'sk-...',
        baseDesc: '任何支持 /v1/chat/completions 的自定义/自建网关（OneAPI/NewAPI 等）',
        modelDesc: '可手动输入任何兼容的模型名称'
    }
};
