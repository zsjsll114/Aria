/* ============================================================
 * voxelium/sceneResolver.js — 「方庭 · Voxelium」情绪场景路由、天气/昼夜决策与歌词分词
 *
 * 零 DOM / WebGL 依赖，供 Node 单元测试与浏览器端共用。
 * ============================================================ */

export const VOXELIUM_SCENE_META = Object.freeze({
    cottage: {
        id: 'cottage',
        zh: '暮色木屋',
        en: 'OAK COTTAGE',
        coords: 'CHUNK [0, 0] · PLAINS',
        isLight: false,
        defaultLighting: 'sunset',
        defaultWeather: 'embers',
        accent: '#f2a452',
        emotion: '#ff7d4d',
        bgDark: '#17121c',
        bgLight: '#d8c5b2',
    },
    mineshaft: {
        id: 'mineshaft',
        zh: '深渊矿井',
        en: 'ABANDONED MINESHAFT',
        coords: 'CHUNK [-2, 4] · Y -24',
        isLight: false,
        defaultLighting: 'underground',
        defaultWeather: 'embers',
        accent: '#f0b65a',
        emotion: '#ff6e48',
        bgDark: '#0b0d12',
        bgLight: '#181c24',
    },
    geode: {
        id: 'geode',
        zh: '紫晶秘窟',
        en: 'AMETHYST GEODE',
        coords: 'CHUNK [3, -5] · Y -18',
        isLight: false,
        defaultLighting: 'underground',
        defaultWeather: 'fireflies',
        accent: '#c084fc',
        emotion: '#e879f9',
        bgDark: '#100b1b',
        bgLight: '#1d1530',
    },
    coop: {
        id: 'coop',
        zh: '田园鸡舍',
        en: 'CHICKEN COOP',
        coords: 'CHUNK [1, 2] · MEADOW',
        isLight: true,
        defaultLighting: 'day',
        defaultWeather: 'clear',
        accent: '#5ca34e',
        emotion: '#d95b38',
        bgDark: '#16212c',
        bgLight: '#c6dff0',
    },
    village: {
        id: 'village',
        zh: '晴日村落',
        en: 'VILLAGE SQUARE',
        coords: 'CHUNK [4, -1] · PLAINS VILLAGE',
        isLight: true,
        defaultLighting: 'day',
        defaultWeather: 'clear',
        accent: '#e09145',
        emotion: '#d84a3a',
        bgDark: '#18202c',
        bgLight: '#cbe0f2',
    },
    forest: {
        id: 'forest',
        zh: '桦林秘径',
        en: 'BIRCH GROVE',
        coords: 'CHUNK [-3, 2] · BIRCH FOREST',
        isLight: false,
        defaultLighting: 'sunset',
        defaultWeather: 'fireflies',
        accent: '#e6b85c',
        emotion: '#ff9648',
        bgDark: '#161b1c',
        bgLight: '#d8d2bc',
    },
    valley: {
        id: 'valley',
        zh: '雪松樱谷',
        en: 'ALPINE VALLEY',
        coords: 'CHUNK [6, -7] · SNOWY GROVE',
        isLight: true,
        defaultLighting: 'day',
        defaultWeather: 'snow',
        accent: '#f08db4',
        emotion: '#e25c92',
        bgDark: '#131d2b',
        bgLight: '#d2e5f5',
    },
    river: {
        id: 'river',
        zh: '石桥溪渡',
        en: 'RIVER CROSSING',
        coords: 'CHUNK [-1, 5] · RIVER VALLEY',
        isLight: true,
        defaultLighting: 'day',
        defaultWeather: 'clear',
        accent: '#3cb8c6',
        emotion: '#2b86d6',
        bgDark: '#12222c',
        bgLight: '#c2e2f2',
    },
    nether_portal: {
        id: 'nether_portal',
        zh: '地狱传送门',
        en: 'NETHER PORTAL',
        coords: 'CHUNK [0, -8] · NETHER RIFT',
        isLight: false,
        defaultLighting: 'nether',
        defaultWeather: 'embers',
        accent: '#c068ff',
        emotion: '#ff7038',
        bgDark: '#1c0a14',
        bgLight: '#2c1420',
    },
    end_portal: {
        id: 'end_portal',
        zh: '末地传送门房间',
        en: 'END PORTAL ROOM',
        coords: 'CHUNK [-6, 9] · STRONGHOLD Y -12',
        isLight: false,
        defaultLighting: 'underground',
        defaultWeather: 'fireflies',
        accent: '#3be8d8',
        emotion: '#50f0a8',
        bgDark: '#0b141a',
        bgLight: '#16242d',
    },
    end_island: {
        id: 'end_island',
        zh: '末地主岛',
        en: 'THE END ISLAND',
        coords: 'THE END [0, 0] · EVENT HORIZON',
        isLight: false,
        defaultLighting: 'end',
        defaultWeather: 'fireflies',
        accent: '#f5b870',
        emotion: '#d47cff',
        bgDark: '#070412',
        bgLight: '#140c26',
    },
    end_city: {
        id: 'end_city',
        zh: '末地城与末地船',
        en: 'END CITY & SHIP',
        coords: 'THE END [64, -32] · OUTER ISLANDS',
        isLight: false,
        defaultLighting: 'end',
        defaultWeather: 'fireflies',
        accent: '#d084f5',
        emotion: '#f5d482',
        bgDark: '#0b0618',
        bgLight: '#1a102e',
    },
    bastion: {
        id: 'bastion',
        zh: '猪灵堡垒',
        en: 'BASTION REMNANT',
        coords: 'NETHER [12, -18] · TREASURE RAMPART',
        isLight: false,
        defaultLighting: 'nether',
        defaultWeather: 'embers',
        accent: '#f5be48',
        emotion: '#ff6428',
        bgDark: '#1c0a0b',
        bgLight: '#2e1412',
    },
    stronghold: {
        id: 'stronghold',
        zh: '末地要塞',
        en: 'STRONGHOLD LIBRARY',
        coords: 'CHUNK [-6, 8] · GRAND ARCHIVE',
        isLight: false,
        defaultLighting: 'underground',
        defaultWeather: 'clear',
        accent: '#e2aa60',
        emotion: '#a8c890',
        bgDark: '#101218',
        bgLight: '#1c202a',
    },
    ghost_forest: {
        id: 'ghost_forest',
        zh: '幽魂森林',
        en: 'SPECTRAL SOUL FOREST',
        coords: 'NETHER [-9, 14] · WARPED & SOUL VALLEY',
        isLight: false,
        defaultLighting: 'nether',
        defaultWeather: 'fireflies',
        accent: '#42e8f5',
        emotion: '#68b8ff',
        bgDark: '#08181f',
        bgLight: '#122832',
    },
});

export const VOXELIUM_SCENE_IDS = Object.freeze(Object.keys(VOXELIUM_SCENE_META));

export const VOXELIUM_WEATHER_IDS = Object.freeze(['auto', 'clear', 'rain', 'snow', 'fireflies', 'embers']);
export const VOXELIUM_LIGHTING_IDS = Object.freeze(['auto', 'day', 'sunset', 'night', 'underground', 'nether', 'end']);
export const VOXELIUM_FRAME_IDS = Object.freeze(['glass', 'floating', 'open']);
export const VOXELIUM_TRANSITION_IDS = Object.freeze(['lift', 'dissolve', 'cut']);

function stableHash(str) {
    const text = String(str || 'aria-voxelium');
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
}

/**
 * 收集歌曲 + AI 元数据的情绪语料文本
 * @param {Record<string, any>|null} songData
 * @param {Record<string, any>|null} aiData
 */
function buildCorpus(songData, aiData) {
    return [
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
}

/**
 * 按曲风 / AI 情绪智能匹配主世界微缩生态龛（支持手动指定覆盖）
 * @param {string} preferred
 * @param {Record<string, any>|null} [songData]
 * @param {Record<string, any>|null} [aiData]
 * @returns {string}
 */
export function resolveVoxeliumScene(preferred, songData = null, aiData = null, trackKey = '') {
    if (preferred && preferred !== 'auto' && Object.prototype.hasOwnProperty.call(VOXELIUM_SCENE_META, preferred)) {
        return preferred;
    }

    const corpus = buildCorpus(songData, aiData);
    const cue = sceneCue(corpus);
    if (cue) return cue;
    const key = trackKey || voxeliumTrackKey(songData);
    const palette = moodPalette(corpus) || VOXELIUM_SCENE_IDS;
    return palette[stableHash(key) % palette.length];
}

// Prefer the playback identity, not a common mood word or identical display title.
export function voxeliumTrackKey(song, lines = []) {
    const id = song?.mid || song?.id || song?.url;
    if (id != null && id !== '') return JSON.stringify([song?.source || '', String(id)]);
    const name = song?.title || song?.song || song?.name;
    if (name) return JSON.stringify([name, song?.artist || song?.singer || '']);
    return JSON.stringify(lines.slice(0, 4).map(line => line?.original || line?.text || ''));
}

function moodPalette(text) {
    if (/(古典|交响|classical|symphon)/i.test(text)) return ['stronghold', 'valley', 'cottage', 'river', 'forest'];
    if (/(浪漫|柔情|安静|平静|感伤|忧伤|romantic|tender|gentle|calm|wistful|sad)/i.test(text)) return ['cottage', 'river', 'forest', 'geode', 'valley'];
    return null;
}

function sceneCue(corpus) {
    if (/(黑洞|奇点|引力透镜|吸积盘|末地主岛|末影龙|终末|视界|星渊|虚空|black\s*hole|singularity|accretion|end\s*island|ender\s*dragon|event\s*horizon|oblivion|void)/.test(corpus)) {
        return 'end_island';
    }
    if (/(末地城|末地船|飞船|浮空城|紫珀|天空之城|星舰|方舟|远征|end\s*city|end\s*ship|airship|starship|floating\s*city|purpur|citadel)/.test(corpus)) {
        return 'end_city';
    }
    if (/(末地传送门|末影之眼|封印祭坛|秘室|古老仪式|end\s*portal|eye\s*of\s*ender|sanctum|ritual)/.test(corpus)) {
        return 'end_portal';
    }
    if (/(末地要塞|图书馆|书架|藏书|典籍|古籍|长廊|回廊|stronghold|library|bookshelf|archive|corridor)/.test(corpus)) {
        return 'stronghold';
    }
    if (/(猪灵|堡垒|黑石|黄金宝库|熔岩|岩浆|战歌|霸气|狂澜|bastion|piglin|fortress|treasury|lava|gilded|conquest)/.test(corpus)) {
        return 'bastion';
    }
    if (/(地狱传送门|下界传送门|地狱|下界|炼狱|黑曜石|传送门|炽焰|烈火|地火|nether\s*portal|nether|inferno|obsidian|portal|hellfire|blaze)/.test(corpus)) {
        return 'nether_portal';
    }
    if (/(幽魂|幽灵|灵魂|亡灵|鬼火|诡异林|迷雾森林|冥界|彼岸|幽暗|诡谲|哥特|ghost|soul|spectral|phantom|wisp|warped\s*forest|gothic|haunted)/.test(corpus)) {
        return 'ghost_forest';
    }
    if (/(紫水晶|晶洞|水晶|星河|星空|银河|宇宙|星辰|星光|梦境|梦幻|空灵|神秘|幻想|电子|合成器|amethyst|geode|crystal|starry|galaxy|dream|ethereal|mystic|ambient|synth|cosmic|magic)/.test(corpus)) {
        return 'geode';
    }
    if (/(矿洞|矿井|深渊|地下|隧道|暗黑|摇滚|金属|重低音|工业|压抑|紧张|孤夜|悬疑|黑夜|风暴|mine|mineshaft|cave|abyss|underground|dark|rock|metal|industrial|tense|storm|shadow|noir)/.test(corpus)) {
        return 'mineshaft';
    }
    if (/(雪山|山谷|峡谷|雪|樱花|落樱|冬|寒|冰|霜|绝景|壮阔|苍茫|飘雪|valley|alpine|mountain|snow|sakura|cherry|winter|glacier|frost|epic)/.test(corpus)) {
        return 'valley';
    }
    if (/(河|溪|桥|船|渡口|海|海风|水|海岸|漂流|远航|夏日|旅行|远方|出发|river|stream|bridge|boat|ferry|water|ocean|sea|voyage|journey|summer|coastal)/.test(corpus)) {
        return 'river';
    }
    if (/(森林|树林|白桦|林间|秘境|露营|萤火|漫步|自然|绿野|清新|微醺|独立|forest|woods|birch|grove|camp|firefl|nature|indie|wander|woodland)/.test(corpus)) {
        return 'forest';
    }
    if (/(村|村庄|集市|广场|小镇|喷泉|街|烟火气|欢聚|热闹|日常|流行|轻快|village|town|plaza|square|market|fountain|street|lively|pop|festival)/.test(corpus)) {
        return 'village';
    }
    if (/(鸡舍|农场|田园|牧场|清晨|晴朗|阳光|欢快|明快|治愈|轻松|春日|微风|萌|草地|farm|coop|chicken|meadow|sunny|cheerful|bright|happy|breeze|spring|playful|fresh)/.test(corpus)) {
        return 'coop';
    }
    if (/(木屋|小屋|黄昏|日落|暮色|晚霞|篝火|炉火|回家|归途|乡愁|怀旧|民谣|木吉他|温暖|抒情|思念|告别|cottage|cabin|sunset|dusk|twilight|hearth|home|nostalg|folk|acoustic|warm|ballad|melanchol|autumn)/.test(corpus)) {
        return 'cottage';
    }

    return null;
}

/**
 * 曲中动态情绪转场判定：
 * 仅在自动选景 + 开启动态情绪切换时触发，具备 >=28s 冷却时间，避免高频闪切。
 * @param {object} params
 * @param {string} params.currentSceneId
 * @param {string} params.preferredScene
 * @param {boolean} params.emotionSwitchEnabled
 * @param {number} params.timeSec
 * @param {number} params.lastSwitchSec
 * @param {string} [params.trackKey]
 * @param {number|string} [params.sectionId]
 * @param {boolean} [params.sectionAvailable]
 * @param {string[]} [params.previousScenes]
 * @param {string} params.lineText
 * @param {string} params.sectionRole
 * @param {number} params.energy
 * @param {Record<string, any>|null} [params.aiData]
 * @returns {string|null} 返回需要切入的新场景 ID，或 null 表示保持当前场景
 */
export function resolveDynamicEmotionScene({
    currentSceneId,
    preferredScene = 'auto',
    emotionSwitchEnabled = true,
    timeSec = 0,
    lastSwitchSec = -999,
    lineText = '',
    sectionRole = 'verse',
    energy = 0,
    aiData = null,
    trackKey = '',
    sectionId = 0,
    sectionAvailable = true,
    previousScenes = [],
}) {
    if (!emotionSwitchEnabled) return null;
    if (preferredScene && preferredScene !== 'auto') return null;
    if (timeSec < 12 || (timeSec - lastSwitchSec) < 28) return null;

    const text = String(lineText || '').toLowerCase();
    // 1. 强意象歌词触发（精准匹配全维度 15 套意境）
    let candidate = null;
    if (/(黑洞|奇点|引力|终末|虚空|视界|black\s*hole|singularity|void|oblivion)/.test(text)) {
        candidate = 'end_island';
    } else if (/(飞船|方舟|天空之城|星舰|末地城|末地船|airship|starship|end\s*city)/.test(text)) {
        candidate = 'end_city';
    } else if (/(末地传送门|末影之眼|end\s*portal|eye\s*of\s*ender)/.test(text)) {
        candidate = 'end_portal';
    } else if (/(传送门|地狱|炼狱|烈火|炽焰|portal|inferno|hellfire|blaze)/.test(text)) {
        candidate = 'nether_portal';
    } else if (/(堡垒|黄金|熔岩|岩浆|战歌|bastion|lava|fortress)/.test(text)) {
        candidate = 'bastion';
    } else if (/(幽魂|灵魂|鬼火|彼岸|幽暗|ghost|soul|phantom|spectral)/.test(text)) {
        candidate = 'ghost_forest';
    } else if (/(图书馆|书页|典籍|古籍|要塞|长廊|library|stronghold|archive)/.test(text)) {
        candidate = 'stronghold';
    } else if (/(星河|星空|水晶|光年|梦境|闪耀|星光|galaxy|crystal|dream|starlight)/.test(text)) {
        candidate = 'geode';
    } else if (/(深渊|矿|地底|黑暗|雷电|轰鸣|坠落|abyss|thunder|darkness|underground)/.test(text)) {
        candidate = 'mineshaft';
    } else if (/(飞雪|白雪|雪山|山谷|樱花|落樱|冰川|snow|sakura|mountain|valley)/.test(text)) {
        candidate = 'valley';
    } else if (/(河流|小溪|石桥|小船|渡口|大海|浪花|river|bridge|boat|ocean|stream)/.test(text)) {
        candidate = 'river';
    } else if (/(森林|树林|林间|萤火|篝火|露营|forest|woods|firefly|grove)/.test(text)) {
        candidate = 'forest';
    } else if (/(村庄|小镇|集市|广场|喷泉|街角|village|town|market|plaza)/.test(text)) {
        candidate = 'village';
    } else if (/(阳光|清晨|微风|草地|笑声|蓝天|晴天|sunshine|morning|meadow|breeze)/.test(text)) {
        candidate = 'coop';
    } else if (/(黄昏|日落|灯火|炉火|回家|晚风|归途|sunset|lantern|home|twilight)/.test(text)) {
        candidate = 'cottage';
    }

    // A weak mood is not a concrete location. Never hash the mood in isolation:
    // that used to translate neutral -> library, romantic -> portal on every track.
    if (!candidate && sectionAvailable) {
        const segments = aiData?.emotionSegments;
        const seg = Array.isArray(segments) && segments.find(s => s && timeSec >= Number(s.start) && timeSec < Number(s.end));
        const mood = String(seg?.mood || seg?.emotion || '').toLowerCase();
        candidate = mood && sceneCue(mood);
        let pool = mood && moodPalette(mood);
        if (!pool && sectionRole === 'chorus' && energy >= 0.68) {
            pool = ['valley', 'village', 'river', 'geode', 'end_city', 'bastion', 'end_island'];
        } else if (!pool && (sectionRole === 'bridge' || sectionRole === 'interlude')) {
            pool = ['cottage', 'forest', 'river', 'stronghold', 'geode', 'mineshaft', 'ghost_forest'];
        }
        if (!candidate && pool) {
            // A repeated neutral verse need not tour the museum. Pick once per
            // section, avoid the last few cuts, and stay reproducible per song.
            const fresh = pool.filter(id => id !== currentSceneId && !previousScenes.includes(id));
            if (fresh.length) candidate = fresh[stableHash(JSON.stringify([trackKey, sectionId, sectionRole, mood])) % fresh.length];
        }
    }

    if (!candidate || candidate === currentSceneId || !VOXELIUM_SCENE_META[candidate]) {
        return null;
    }
    return candidate;
}

const NO_PRECIP_SCENES = new Set([
    'mineshaft', 'geode', 'nether_portal', 'end_portal',
    'end_island', 'end_city', 'bastion', 'stronghold', 'ghost_forest',
]);

/**
 * 解析当前天气模式（支持手动覆写，否则结合场景特征与歌曲情绪自动匹配）
 */
export function resolveVoxeliumWeather(preferredWeather, sceneId, songData = null, aiData = null) {
    if (preferredWeather && preferredWeather !== 'auto' && VOXELIUM_WEATHER_IDS.includes(preferredWeather)) {
        return preferredWeather;
    }
    const meta = VOXELIUM_SCENE_META[sceneId] || VOXELIUM_SCENE_META.cottage;
    const corpus = buildCorpus(songData, aiData);
    // 地下/下界/末地维度场景不落主世界雨雪，保持专属氛围粒子
    if (NO_PRECIP_SCENES.has(sceneId)) {
        return meta.defaultWeather;
    }
    if (/(雪|冬|寒|冰|霜|snow|winter|frost|cold)/.test(corpus)) return 'snow';
    if (/(雨|泪|湿|阴|淋|伤感|离别|思念|忧伤|rain|tears|sad|melanchol|storm|cry)/.test(corpus)) return 'rain';
    if (/(萤火|星|梦|夜|浪漫|firefl|star|dream|night|romantic)/.test(corpus)) return 'fireflies';
    return meta.defaultWeather;
}

/**
 * 解析当前昼夜光影预设
 */
export function resolveVoxeliumLighting(preferredLighting, sceneId, songData = null, aiData = null) {
    if (preferredLighting && preferredLighting !== 'auto' && VOXELIUM_LIGHTING_IDS.includes(preferredLighting)) {
        return preferredLighting;
    }
    const meta = VOXELIUM_SCENE_META[sceneId] || VOXELIUM_SCENE_META.cottage;
    if (sceneId === 'end_island' || sceneId === 'end_city') return 'end';
    if (sceneId === 'nether_portal' || sceneId === 'bastion' || sceneId === 'ghost_forest') return 'nether';
    if (sceneId === 'mineshaft' || sceneId === 'geode' || sceneId === 'end_portal' || sceneId === 'stronghold') return 'underground';
    const corpus = buildCorpus(songData, aiData);
    if (/(深夜|午夜|夜晚|月光|失眠|晚安|night|midnight|moon|nocturne)/.test(corpus)) return 'night';
    if (/(清晨|正午|晴朗|夏日|阳光|morning|sunny|bright|daylight)/.test(corpus)) return 'day';
    if (/(黄昏|日落|晚霞|暮色|夕阳|sunset|dusk|twilight)/.test(corpus)) return 'sunset';
    return meta.defaultLighting;
}

/**
 * 根据乐段角色返回叙事运镜索引（0=全景展台 1=中景环绕 2=副歌焦距特写）
 */
export function pickVoxeliumShot(sectionRole, isChorus = false) {
    if (isChorus || sectionRole === 'chorus') return 2;
    if (sectionRole === 'intro' || sectionRole === 'outro' || sectionRole === 'interlude') return 0;
    return 1;
}

/**
 * 将歌词行拆为支持双语空格保留的渲染单元（复用箱庭经验证的逐字/逐词不吞空格逻辑）
 * @param {any} line
 * @param {number} lineStart
 * @param {number} lineEnd
 */
export function buildVoxeliumLyricUnits(line, lineStart, lineEnd) {
    const orig = String(line?.original || line?.text || '');
    const dur = Math.max(1, lineEnd - lineStart);
    const words = Array.isArray(line?.words) && line.words.length > 0 ? line.words : null;

    if (words) {
        const units = [];
        let cursor = 0;
        for (let i = 0; i < words.length; i++) {
            const w = words[i];
            const txt = String(w?.text ?? '');
            if (!txt) continue;
            const found = orig.indexOf(txt, cursor);
            if (found > cursor) {
                const gap = orig.slice(cursor, found);
                if (gap) {
                    const prevEnd = units.length ? units[units.length - 1].end : lineStart;
                    units.push({
                        text: gap,
                        start: prevEnd,
                        end: Math.max(prevEnd + 1, Number(w.start ?? prevEnd)),
                        isSpace: /^\s+$/.test(gap),
                    });
                }
                cursor = found + txt.length;
            } else if (found === cursor) {
                cursor += txt.length;
            }
            const ws = Number.isFinite(Number(w.start)) ? Number(w.start) : lineStart + (dur * i) / words.length;
            const we = Number.isFinite(Number(w.end)) && Number(w.end) > ws
                ? Number(w.end)
                : Math.min(lineEnd, ws + dur / words.length);
            units.push({
                text: txt,
                start: ws,
                end: Math.max(ws + 1, we),
                isSpace: /^\s+$/.test(txt),
            });
        }
        if (cursor < orig.length) {
            const tail = orig.slice(cursor);
            const lastEnd = units.length ? units[units.length - 1].end : lineStart;
            units.push({
                text: tail,
                start: lastEnd,
                end: Math.max(lastEnd + 1, lineEnd),
                isSpace: /^\s+$/.test(tail),
            });
        }
        if (units.length) return units;
    }

    const chars = Array.from(orig);
    if (!chars.length) return [];
    const step = dur / chars.length;
    return chars.map((ch, i) => ({
        text: ch,
        start: lineStart + i * step,
        end: lineStart + (i + 1) * step,
        isSpace: /^\s+$/.test(ch),
    }));
}
