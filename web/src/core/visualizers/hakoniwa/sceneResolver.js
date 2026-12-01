/* ============================================================
 * hakoniwa/sceneResolver.js — 「箱庭 · Hakoniwa」场景匹配、运镜与分词纯逻辑
 *
 * 零 DOM / WebGL 依赖，便于 Node 侧单元测试直接验证匹配规则与分词不变量。
 * ============================================================ */

export const HAKONIWA_SCENE_META = Object.freeze({
    greenhouse: {
        id: 'greenhouse',
        zh: '晴日花房',
        en: 'SHIZUKU GREENHOUSE',
        isLight: true,
        accent: '#5d9b6b',
        emotion: '#d45d48',
    },
    nightstop: {
        id: 'nightstop',
        zh: '雨夜旧站',
        en: 'MIDNIGHT BUS STOP',
        isLight: false,
        accent: '#f0b65a',
        emotion: '#ff7d54',
    },
    subway: {
        id: 'subway',
        zh: '午夜月台',
        en: 'SUBWAY CUTAWAY',
        isLight: false,
        accent: '#f2c138',
        emotion: '#68c2ff',
    },
    corner: {
        id: 'corner',
        zh: '街角杂货',
        en: 'YAMADA CORNER SHOP',
        isLight: true,
        accent: '#c43a36',
        emotion: '#c43a36',
    },
});

export const HAKONIWA_SCENE_IDS = Object.freeze(['greenhouse', 'nightstop', 'subway', 'corner']);

/**
 * 按曲风 / AI 情绪智能匹配四套微缩场景（支持手动指定覆盖）
 * @param {string} preferred 'auto' | 'greenhouse' | 'nightstop' | 'subway' | 'corner'
 * @param {Record<string, any>|null} [songData]
 * @param {Record<string, any>|null} [aiData]
 * @returns {'greenhouse'|'nightstop'|'subway'|'corner'}
 */
export function resolveHakoniwaScene(preferred, songData = null, aiData = null) {
    if (preferred && preferred !== 'auto' && Object.prototype.hasOwnProperty.call(HAKONIWA_SCENE_META, preferred)) {
        return /** @type {'greenhouse'|'nightstop'|'subway'|'corner'} */ (preferred);
    }

    const corpus = [
        aiData?.mood,
        aiData?.emotion,
        aiData?.theme,
        aiData?.genre,
        aiData?.style,
        aiData?.summary,
        songData?.title,
        songData?.song,
        songData?.name,
        songData?.artist,
        songData?.singer,
    ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

    if (/(夜|雨|孤|泪|伤|悲|蓝调|深夜|晚安|失眠|旧|雪|雾|night|rain|sad|melanchol|blue|r&b|ballad|lonely|midnight|slow|tear|sorrow)/.test(corpus)) {
        return 'nightstop';
    }
    if (/(都市|地铁|站台|电子|摇滚|赛博|霓虹|城市|霓|列车|疾驰|city\s*pop|urban|electro|synth|rock|metro|subway|train|neon|cyber|funk|drive)/.test(corpus)) {
        return 'subway';
    }
    if (/(复古|动漫|元气|轻流|街角|夏日|少年|热血|快乐|酒|昭和|retro|anime|pop|upbeat|happy|arcade|pixel|corner|bright|cheer)/.test(corpus)) {
        return 'corner';
    }
    if (/(民谣|治愈|晴|花|春|风|森|日系|轻快|微风|暖|清晨|folk|heal|sunny|flower|garden|spring|acoustic|warm|gentle|morning|breeze)/.test(corpus)) {
        return 'greenhouse';
    }

    // 确定性歌名哈希轮转（确保无 AI 情绪数据时不同歌曲呈现丰富场景）
    const titleStr = String(songData?.title || songData?.song || songData?.name || 'aria');
    let hash = 0;
    for (let i = 0; i < titleStr.length; i++) {
        hash = ((hash * 31) + titleStr.charCodeAt(i)) >>> 0;
    }
    return HAKONIWA_SCENE_IDS[hash % HAKONIWA_SCENE_IDS.length];
}

/**
 * 按当前行序号与高潮标记决定叙事运镜机位：
 *   0 = 前奏/间奏全景微缩盒
 *   1 = 主歌街角/门面中景
 *   2 = 副歌特写（推入花房内部 / 贴近公车亭 / 月台低角看列车）
 *   3 = 过门/侧角建筑构图
 * @param {number} activeIdx
 * @param {number} totalLines
 * @param {boolean} isChorus
 * @returns {number}
 */
export function pickNarrativeShot(activeIdx, totalLines, isChorus) {
    if (activeIdx < 0 || totalLines <= 0) return 0;
    if (isChorus) return 2;
    if (activeIdx <= 1) return 0;
    const phase = Math.floor(activeIdx / 4) % 4;
    if (phase === 0) return 0;
    if (phase === 1) return 1;
    if (phase === 2) return 2;
    return 3;
}

/**
 * 将中英混合文本拆分为「CJK 逐字 + 拉丁/数字整词 + 显式空格」单元（不吞空格）
 * @param {string} text
 * @returns {Array<{text: string, isSpace: boolean}>}
 */
export function tokenizeBilingualText(text) {
    const out = [];
    const re = /(\s+|[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*[.,!?;:]*|.)/gu;
    let m;
    while ((m = re.exec(text)) !== null) {
        const tok = m[0];
        if (!tok) continue;
        out.push({ text: tok, isSpace: /^\s+$/.test(tok) });
    }
    return out;
}

/**
 * 将单行歌词拆分为中英混合逐词/逐字渲染单元（严格保留英文空格且防御除零 NaN）
 * @param {Record<string, any>} line
 * @param {number} lineStart
 * @param {number} lineEnd
 * @param {Set<string>} emotionSet
 */
export function buildHakoniwaLyricUnits(line, lineStart, lineEnd, emotionSet) {
    const text = String(line?.original || line?.text || '').trim();
    if (!text) return [];
    const safeStart = Number.isFinite(lineStart) ? lineStart : 0;
    const safeEnd = Number.isFinite(lineEnd) && lineEnd > safeStart ? lineEnd : safeStart + 4200;

    const words = Array.isArray(line?.words) && line.words.length > 0 ? line.words : null;
    const raw = [];
    if (words) {
        for (let wi = 0; wi < words.length; wi++) {
            const w = words[wi];
            const wt = String(w?.text ?? w?.word ?? '');
            if (!wt) continue;
            const ws = Number(w?.start ?? w?.startTime ?? safeStart);
            const rawWe = Number(w?.end ?? w?.endTime ?? (ws + (Number(w?.duration) || 300)));
            const start = Number.isFinite(ws) ? ws : safeStart;
            const end = Number.isFinite(rawWe) && rawWe > start ? rawWe : start + 1;
            // 拆分尾随空格，避免 inline-block 吞掉词间空格
            const leadMatch = /^(\s*)(.*?)(\s*)$/s.exec(wt);
            const lead = leadMatch ? leadMatch[1] : '';
            const core = leadMatch ? leadMatch[2] : wt;
            const trail = leadMatch ? leadMatch[3] : '';
            if (lead) raw.push({ text: lead, start, end: start + 1, isSpace: true });
            if (core) raw.push({ text: core, start, end, isSpace: false });
            if (trail && wi < words.length - 1) {
                raw.push({ text: trail, start: end, end: end + 1, isSpace: true });
            } else if (!trail && wi < words.length - 1) {
                const nextT = String(words[wi + 1]?.text ?? words[wi + 1]?.word ?? '');
                if (/[A-Za-z0-9.,!?;:]$/.test(core) && /^[A-Za-z0-9]/.test(nextT)) {
                    raw.push({ text: ' ', start: end, end: end + 1, isSpace: true });
                }
            }
        }
    } else {
        const tokens = tokenizeBilingualText(text);
        const span = Math.max(300, safeEnd - safeStart);
        const step = span / Math.max(1, tokens.length);
        for (let i = 0; i < tokens.length; i++) {
            const s = safeStart + i * step;
            raw.push({
                text: tokens[i].text,
                start: s,
                end: Math.max(s + 1, safeStart + (i + 1) * step),
                isSpace: tokens[i].isSpace,
            });
        }
    }

    return raw.map((u) => {
        const clean = u.text.trim().toLowerCase();
        const isEmotion = !u.isSpace && clean.length > 0 && emotionSet && emotionSet.size > 0
            && [...emotionSet].some((kw) => clean.includes(kw) || kw.includes(clean));
        return {
            text: u.text,
            start: u.start,
            end: Math.max(u.start + 1, u.end),
            isSpace: Boolean(u.isSpace || /^\s+$/.test(u.text)),
            isEmotion,
        };
    });
}
