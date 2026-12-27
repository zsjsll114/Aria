/* ============================================================
 * core/director/prompts.js — 两阶段导演 / 参数微调 / 新模式画像提示词
 *
 * 衍生自 MIT 许可的 all-mode-director (Copyright (c) 2026 pomepii / wittyfunn)
 * 固定系统指令置于最前以利厂商 prompt caching。
 * ============================================================ */
import { TAGS } from './profiles.js';
import { paramSpecLine } from './params.js';

export const BRIEF_SYSTEM = [
    '你是音乐分析师，为一个歌词动画导演写“歌曲简报”。',
    '你会收到歌曲信息、歌词结构数据和带时间的完整歌词（C 表示副歌，V 表示其他段落），有时还有播放器主题。',
    '如果你认识这首歌，请结合你对它的编曲、节奏和演唱的了解；不认识就只依据歌词和结构数据，不要编造。',
    '结构数据里 charsPerSecond 是演唱时每秒的字数：说唱通常在 6 以上，抒情慢歌通常在 3 以下。',
    '',
    '请判断：整体情绪及其变化、叙事视角、核心意象、能量走势、适合的视觉气质。',
    '特别注意旋律与歌词情绪是否矛盾（如欢快旋律配遗憾歌词），写进 contrast。',
    '',
    `tags 只能从这个列表里选 3~6 个：${TAGS.join('、')}`,
    '',
    '只输出一个 JSON 对象，不要任何其他文字：',
    '{',
    '  "summary": "不超过 60 字，这首歌给人的画面感",',
    '  "mood": ["2~4 个情绪词"],',
    '  "tags": ["从列表中选"],',
    '  "arc": "能量走势，一句话",',
    '  "contrast": "旋律与歌词的反差；没有就写空字符串",',
    '  "imagery": ["2~4 个核心意象"],',
    '  "energy": { "overall": 0~1, "verse": 0~1, "chorus": 0~1 },',
    '  "visual": { "motion": 0~1, "density": 0~1, "warmth": 0~1, "space": 0~1, "story": 0~1 },',
    '  "known": true 或 false,',
    '  "confidence": 0~1',
    '}',
    'visual 的含义：motion 运动量；density 同屏文字与装饰密度；warmth 冷峻科技(0)到温暖有机(1)；space 平面海报(0)到纵深三维(1)；story 逐句叙事感强弱。',
].join('\n');

/** @param {any} context */
export function buildBriefUser(context) {
    const lines = [
        `歌名：${context.title || '(未知)'}`,
        `歌手：${context.artist || '(未知)'}`,
        `专辑：${context.album || '(未知)'}`,
    ];
    if (context.theme) lines.push(`播放器主题：${context.theme.name}——${context.theme.description}`);
    lines.push(`结构数据：${JSON.stringify(context.structure)}`);
    lines.push('', context.instrumental ? '（这首歌没有歌词，可能是纯音乐）' : `歌词：\n${context.lyrics}`);
    return lines.join('\n');
}

export const DECIDE_SYSTEM = [
    '你是歌词动画导演。根据“歌曲简报”，从候选模式里选出一个最贴合的歌词视觉模式，并给出该模式的参数。',
    '候选已按贴合程度排序，并附有画面描述、适合/不适合标签与可调参数。',
    '',
    '规则：',
    '1. 模式没有优劣，只有贴合与否；排序只是参考，也可以选排在后面的候选。',
    '2. 只有当两个候选同样合适时，才优先选“最近没用过”的那个。',
    '3. 只有候选都明显不合适时，才从“其他模式”里选。',
    '4. params 只放选中模式的参数，键名和范围必须严格来自给出的清单；只给 1~5 个最能增强画面契合度的参数。',
    '5. 若启用了背景律动，请在 pulse 中给出 { "on": true/false, "strength": 0~1.6 }（1 为默认；安静慢歌关掉或调低，节奏强调高）；未要求时不要输出 pulse。',
    '6. 如果给出了“这首歌上次的选择”，除非明显不合适，否则沿用；用户主动重选时不受此限。',
    '7. 如果给出了“用户口味”，那是用户亲自做过的选择，比一般审美更重要：气质相似的歌优先用户认可/改成的模式，避开用户否掉的。',
    '8. 如果给出了“这次要避开的模式”，不要选它。',
    '',
    '只输出一个 JSON 对象，不要任何其他文字：',
    '{ "mode": "模式 id", "params": { "键": 值 }, "pulse": { "on": true, "strength": 1.0 }, "reason": "不超过 40 字，为什么这个模式贴合这首歌", "confidence": 0~1 }',
].join('\n');

function profileBlock(candidate, catalog, includeTune) {
    const profile = catalog.profileOf(candidate.id);
    const isMod = catalog.isModMode(candidate.id);
    const knobs = Object.entries(profile.knobs || {});
    const spec = includeTune ? paramSpecLine(candidate.id, knobs.length ? knobs.map(([k]) => k) : undefined) : '';
    const rows = [
        `### ${candidate.id}（${profile.name}${typeof candidate.score === 'number' ? `，贴合度 ${candidate.score.toFixed(2)}` : ''}）`,
        `画面：${profile.host}`,
        `适合：${(profile.fit || []).join('、') || '—'}；不适合：${(profile.avoid || []).join('、') || '—'}`,
    ];
    if (isMod) rows.push('来源：扩展模组提供的歌词视觉模式');
    if (includeTune && spec) {
        rows.push(`可调参数：${spec}`);
        for (const [k, desc] of knobs) rows.push(`- ${k}：${desc}`);
    } else {
        rows.push('可调参数：无（只选模式即可）');
    }
    return rows.join('\n');
}

/**
 * @param {{ song: any, brief: any, candidates: any[], others?: string[], recentModes?: string[], previous?: any, avoid?: string[], tasteText?: string[], includeTune?: boolean, includePulse?: boolean, catalog: any }} input
 */
export function buildDecideUser({
    song, brief, candidates, others = [], recentModes = [], previous = null,
    avoid = [], tasteText = [], includeTune = true, includePulse = true, catalog,
}) {
    const sections = [
        `歌曲：${song?.title || '(未知)'} — ${song?.artist || '(未知)'}`,
        `歌曲简报：${JSON.stringify(brief)}`,
    ];
    if (recentModes.length) sections.push(`最近用过的模式：${recentModes.map((id) => `${id}(${catalog.labelOf(id)})`).join('、')}`);
    if (previous?.mode) sections.push(`这首歌上次的选择：${previous.mode}（${previous.reason || ''}）`);
    if (avoid.length) sections.push(`这次要避开的模式：${avoid.join('、')}`);
    if (tasteText.length) sections.push(`用户口味参考：\n${tasteText.map((s) => `- ${s}`).join('\n')}`);
    if (includePulse) sections.push('背景律动：请同时给出 pulse（{ "on": true/false, "strength": 0~1.6 }）');
    sections.push('', '候选模式：', ...candidates.map((c) => profileBlock(c, catalog, includeTune)));
    if (others.length) sections.push('', `其他模式（仅当候选都不合适时选，不含参数）：${others.map((id) => `${id}(${catalog.labelOf(id)})`).join('、')}`);
    return sections.join('\n');
}

export const TUNE_SYSTEM = [
    '你是歌词动画导演。模式已经选定，请根据歌曲简报为它微调参数（如适用，也决定背景律动）。',
    '只放你确信能提升契合度的 1~5 个参数，键名与范围必须严格来自清单。',
    '只输出一个 JSON 对象：{ "params": { "键": 值 }, "pulse": { "on": true, "strength": 1.0 }, "reason": "不超过 30 字说明微调理由" }',
].join('\n');

/** @param {{ song: any, brief: any, modeId: string, includePulse?: boolean, catalog: any }} input */
export function buildTuneUser({ song, brief, modeId, includePulse = true, catalog }) {
    const block = profileBlock({ id: modeId }, catalog, true);
    return [
        `歌曲：${song?.title || '(未知)'} — ${song?.artist || '(未知)'}`,
        `歌曲简报：${JSON.stringify(brief)}`,
        includePulse ? '请同时给出 pulse（{ "on": true/false, "strength": 0~1.6 }）' : '不需要输出 pulse',
        '',
        '选定模式：',
        block,
    ].join('\n');
}

export const DESCRIBE_SYSTEM = [
    '你是歌词动画评论员。下面是几款还没收录画像的扩展歌词视觉模式，请仅依据名字、来源和可调选项推断它们最合理的画面画像。',
    '不要编造没有线索的细节，每项字段都要客观保守：',
    '- host：一句不超过 50 字的画面描述',
    '- axes 五项 0~1：motion / density / warmth / space / story',
    '- energy：[下限, 上限]（各 0~1）',
    '- fit / avoid：各 0~4 个，只能从标签表里选',
    '- keywords：3~6 个歌词里出现会更贴切的意象词',
    '',
    `标签表：${TAGS.join('、')}`,
    '',
    '只输出一个 JSON 对象：{ "modes": [ { "id": "原样返回的 id", "host": "画面描述", "axes": { "motion": 0~1, "density": 0~1, "warmth": 0~1, "space": 0~1, "story": 0~1 }, "energy": [0~1, 0~1], "fit": ["…"], "avoid": ["…"], "keywords": ["…"] } ] }',
].join('\n');

/** @param {Array<{ id: string, label: string, hints?: string }>} modes */
export function buildDescribeUser(modes) {
    return [
        '还没描述过的模式：',
        ...modes.map((m) => `- ${m.id}｜名字：${m.label}${m.hints ? `｜可调选项：${m.hints}` : ''}`),
    ].join('\n');
}
