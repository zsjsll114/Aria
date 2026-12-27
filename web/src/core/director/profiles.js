/* ============================================================
 * core/director/profiles.js — Aria 全部 23 种内置歌词视觉模式画像
 *
 * 画像结构与标签词表衍生自 MIT 许可的 all-mode-director
 * (Copyright (c) 2026 pomepii / wittyfunn)，所有模式与可调参数
 * 均按 Aria 真实视觉器（config/appearanceSchema.js）重新编写。
 * ============================================================ */

export const PROFILE_VERSION = 1;

/** 歌曲标签词表：简报与本地打分器共用同一份闭集词汇 */
export const TAGS = Object.freeze([
    // 曲风
    '流行', '抒情', '民谣', '摇滚', '说唱', '电子', 'R&B', '爵士', '古风', '动漫', '管弦', '纯音乐',
    // 情绪
    '温柔', '伤感', '怀旧', '浪漫', '治愈', '激昂', '愤怒', '俏皮', '梦幻', '孤独', '释然', '壮阔', '暗黑',
    // 意象与结构
    '叙事', '对唱', '独白', '城市', '夜晚', '夏天', '青春', '时间', '自然', '科幻', '离别', '庆祝',
]);

/** @type {Record<string, { name: string, host: string, axes: { motion: number, density: number, warmth: number, space: number, story: number }, energy: [number, number], fit: string[], avoid: string[], keywords: string[], penalty?: number, knobs: Record<string, string> }>} */
export const PROFILES = {
    cover: {
        name: '默认模式',
        host: '专辑封面与逐字歌词并列居中/左对齐，清晰克制，经典播放器质感',
        axes: { motion: 0.25, density: 0.35, warmth: 0.55, space: 0.2, story: 0.45 },
        energy: [0.15, 0.75],
        fit: ['流行', '抒情', 'R&B', '治愈', '温柔'],
        avoid: ['暗黑', '科幻'],
        keywords: [],
        penalty: 0.04,
        knobs: {
            fontSize: '歌词字号，少字慢歌可略放大',
            blurLevel: '非当前行模糊强度，0 最清晰，越高越聚焦当下',
            emotionGlow: '情感词发光强度',
            align: '歌词对齐方式',
        },
    },
    lyrics: {
        name: '拾光 · Lyrics',
        host: '无封面干扰的居中聚焦渐隐歌词页，纯粹阅读词句呼吸与留白',
        axes: { motion: 0.2, density: 0.25, warmth: 0.55, space: 0.15, story: 0.65 },
        energy: [0.05, 0.55],
        fit: ['抒情', '民谣', '独白', '温柔', '伤感', '治愈'],
        avoid: ['电子', '愤怒', '说唱'],
        keywords: ['轻声', '安静', '独白', '沉默'],
        knobs: {
            fontSize: '字号比例，越精简越显优雅',
            blurLevel: '非焦点行景深虚化程度',
            emotionGlow: '情感词微光',
        },
    },
    flyin: {
        name: '飞白 · Fly-In',
        host: '逐词飞入浮现并带景深层次感，轻盈灵动、节奏感清晰',
        axes: { motion: 0.62, density: 0.45, warmth: 0.5, space: 0.55, story: 0.45 },
        energy: [0.35, 0.85],
        fit: ['流行', '动漫', '青春', '俏皮', '电子'],
        avoid: ['独白', '纯音乐'],
        keywords: ['飞', '风', '奔跑', '光'],
        knobs: {
            fontSize: '字号大小',
            emotionGlow: '情感词光晕',
        },
    },
    wordcloud: {
        name: '云涌 · WordCloud',
        host: '三维螺旋词云随相机追焦漫游，词句层叠环绕形成信息风暴',
        axes: { motion: 0.72, density: 0.82, warmth: 0.4, space: 0.88, story: 0.3 },
        energy: [0.45, 0.95],
        fit: ['说唱', '电子', '摇滚', '城市', '夜晚'],
        avoid: ['抒情', '民谣', '独白'],
        keywords: ['世界', '人群', '回声', '记忆', '霓虹', '风暴'],
        knobs: {
            wcFontMin: '词云最小字号',
            wcFontMax: '词云最大字号，爆发力强的歌可放大',
            wcDensity: '同屏词密度，说唱/快歌可略高',
            emotionGlow: '高光词辉光',
        },
    },
    tunnel: {
        name: '格律 · Mondrian',
        host: '蒙德里安几何色块透视隧道，理性秩序与节奏推进感极强',
        axes: { motion: 0.75, density: 0.65, warmth: 0.25, space: 0.92, story: 0.25 },
        energy: [0.5, 1.0],
        fit: ['电子', '科幻', '摇滚', '说唱', '城市'],
        avoid: ['古风', '民谣', '温柔'],
        keywords: ['霓虹', '信号', '街灯', '几何', '轨道', '穿梭', '迷宫'],
        knobs: {
            fontSize: '字号',
            emotionGlow: '情感词发光',
        },
    },
    dimension: {
        name: '穿行 · Dimension',
        host: '纵深穿行粒子空间与能量光晕，星际穿梭与电子脉冲氛围',
        axes: { motion: 0.8, density: 0.6, warmth: 0.22, space: 0.96, story: 0.25 },
        energy: [0.5, 1.0],
        fit: ['电子', '科幻', '激昂', '梦幻', '壮阔', '纯音乐'],
        avoid: ['民谣', '古风', '独白'],
        keywords: ['宇宙', '星空', '星河', '银河', '穿越', '未来', '光年', '太空'],
        knobs: {
            fontSize: '字号',
            emotionGlow: '能量光晕强度',
        },
    },
    prism: {
        name: '棱镜 · Prism',
        host: '晶体切面折射、光谱色散与水光焦散，清透闪耀的现代光影空间',
        axes: { motion: 0.58, density: 0.5, warmth: 0.35, space: 0.85, story: 0.3 },
        energy: [0.35, 0.88],
        fit: ['电子', '梦幻', '浪漫', 'R&B', '流行', '动漫'],
        avoid: ['暗黑', '愤怒', '古风'],
        keywords: ['光', '折射', '水晶', '玻璃', '彩虹', '镜子', '光芒', '钻石'],
        knobs: {
            fontSize: '字号',
            emotionGlow: '光谱辉光',
        },
    },
    pv: {
        name: '诗镜 · Verse',
        host: '多镜头分镜排版加后期胶片特效，最接近完整手绘/动效 MV 叙事',
        axes: { motion: 0.78, density: 0.68, warmth: 0.55, space: 0.62, story: 0.9 },
        energy: [0.4, 0.95],
        fit: ['动漫', '摇滚', '流行', '叙事', '激昂', '青春', '庆祝'],
        avoid: ['纯音乐'],
        keywords: ['故事', '烟火', '奔跑', '少年', '屏幕', '电影', '瞬间'],
        knobs: {
            fontSize: '主歌词字号',
            emotionGlow: '情感词发光强度',
        },
    },
    astrolabe: {
        name: '画册 · Folio',
        host: '版画纸墨构图与高反差印刷分镜，像一页页翻开的独立艺术画册',
        axes: { motion: 0.48, density: 0.55, warmth: 0.72, space: 0.38, story: 0.82 },
        energy: [0.2, 0.72],
        fit: ['民谣', '怀旧', '叙事', '爵士', '时间', '离别', '古风'],
        avoid: ['说唱', '愤怒', '科幻'],
        keywords: ['信件', '相片', '日历', '旧时光', '画册', '胶片', '诗'],
        knobs: {
            fontSize: '字号',
            emotionGlow: '重点词微光',
        },
    },
    letterpress: {
        name: '活字 · Letterpress',
        host: '金属铅字与古籍印章留白版式，克制厚重、极富书卷气与排版美学',
        axes: { motion: 0.3, density: 0.45, warmth: 0.75, space: 0.2, story: 0.72 },
        energy: [0.1, 0.6],
        fit: ['民谣', '爵士', '古风', '怀旧', '时间', '独白'],
        avoid: ['电子', '说唱', '激昂'],
        keywords: ['纸', '字', '书', '信', '印记', '诗', '岁月', '旧'],
        knobs: {
            fontSize: '铅字字号',
            emotionGlow: '烫印微光',
        },
    },
    jizura: {
        name: '字面 · Jizura',
        host: '平面海报级高张力动态排版与拼贴切割，凌厉先锋、卡点极强',
        axes: { motion: 0.88, density: 0.78, warmth: 0.35, space: 0.35, story: 0.5 },
        energy: [0.6, 1.0],
        fit: ['说唱', '摇滚', '电子', '愤怒', '激昂', '暗黑', '俏皮'],
        avoid: ['抒情', '治愈', '纯音乐'],
        keywords: ['破碎', '炸裂', '呐喊', '警告', '疯狂', '心跳', '霓虹', '都市'],
        knobs: {
            style: '字面视觉流派风格',
            mood: '排版情绪基调',
            beat: '节拍驱动强度',
            wordSync: '逐字同步模式',
            emotionGlow: '重点色光效',
        },
    },
    vitrail: {
        name: '琉璃龛 · Vitrail',
        host: '哥特彩绘玻璃花窗与圣光浮尘建筑空间，庄严绚丽、极具仪式感',
        axes: { motion: 0.35, density: 0.58, warmth: 0.6, space: 0.82, story: 0.7 },
        energy: [0.25, 0.85],
        fit: ['管弦', '壮阔', '暗黑', '浪漫', '古风', '梦幻'],
        avoid: ['说唱', '俏皮', '夏天'],
        keywords: ['教堂', '玫瑰', '圣光', '祷告', '钟声', '穹顶', '玻璃', '命运', '王座'],
        knobs: {
            fontSize: '字号',
            emotionGlow: '彩窗透光强度',
        },
    },
    focalcut: {
        name: '镜幕 · FocalCut',
        host: '建筑展墙排版与 2.5D 多机位分屏闪切，冷峻摩登、大片剪辑感',
        axes: { motion: 0.8, density: 0.72, warmth: 0.32, space: 0.75, story: 0.68 },
        energy: [0.5, 0.96],
        fit: ['流行', '摇滚', 'R&B', '城市', '夜晚', '激昂', '说唱'],
        avoid: ['民谣', '古风', '治愈'],
        keywords: ['镜头', '银幕', '倒影', '电梯', '街角', '午夜', '灯火'],
        knobs: {
            focalcutPolarity: '明暗极性反转（冷峻暗调或高反差白底）',
            focalcutCutRate: '多机位分屏切镜频率，快歌调高',
            focalcutSplitLens: '分屏镜头切换',
            fontSize: '字号',
        },
    },
    tempera: {
        name: '版画 · Tempera',
        host: '蛋彩构图块与撞色丝网印刷动效，复古波普、手工艺术感浓烈',
        axes: { motion: 0.58, density: 0.68, warmth: 0.78, space: 0.4, story: 0.62 },
        energy: [0.35, 0.82],
        fit: ['俏皮', '爵士', '流行', '夏天', '庆祝', '怀旧', '浪漫'],
        avoid: ['暗黑', '孤独', '纯音乐'],
        keywords: ['画布', '色彩', '夏日', '阳光', '舞', '微笑', '咖啡', '海报'],
        knobs: {
            fontSize: '字号',
            emotionGlow: '撞色微光',
        },
    },
    sumi: {
        name: '浮墨 · Sumi',
        host: '实时生宣水墨渗染流体配竖排诗卷与金缮朱印，东方意境留白',
        axes: { motion: 0.38, density: 0.38, warmth: 0.82, space: 0.45, story: 0.78 },
        energy: [0.1, 0.68],
        fit: ['古风', '抒情', '民谣', '怀旧', '离别', '自然', '孤独'],
        avoid: ['电子', '说唱', '科幻', '愤怒'],
        keywords: ['山水', '墨', '月', '雪', '江湖', '竹', '雁', '梦', '青', '烟雨', '风筝'],
        knobs: {
            sumiPalette: '宣纸墨色主题（xuan 松烟 / celadon 青绿 / moonink 月夜泼墨 / cinnabar 朱砂 / snowpine 雪松）',
            sumiLayout: '排式（vertical 竖排古卷更适合古风；horizontal 横排长卷更适合现代抒情）',
            sumiBleed: '生宣晕墨范围，慢歌调高更绵延',
            sumiGold: '洒金浮尘点缀',
            fontSize: '字号',
        },
    },
    automaton: {
        name: '机械诗 · Automaton',
        host: '精密瑞士陀飞轮齿轮联动 3D 机械翻页字牌剧场，时间感与秩序感强烈',
        axes: { motion: 0.56, density: 0.65, warmth: 0.45, space: 0.78, story: 0.68 },
        energy: [0.3, 0.85],
        fit: ['时间', '科幻', '摇滚', '管弦', '暗黑', '叙事', '爵士'],
        avoid: ['自然', '夏天', '治愈'],
        keywords: ['钟表', '齿轮', '时间', '滴答', '秒针', '宿命', '回溯', '列车', '发条'],
        knobs: {
            fontSize: '字牌字号',
            emotionGlow: '金属高光辉光',
        },
    },
    weave: {
        name: '织声 · Weave',
        host: '逐字点亮针织经纬歌词并编织出歌中风景，温暖细腻的手作温度',
        axes: { motion: 0.36, density: 0.52, warmth: 0.94, space: 0.35, story: 0.8 },
        energy: [0.1, 0.6],
        fit: ['治愈', '温柔', '民谣', '浪漫', '怀旧', '自然'],
        avoid: ['电子', '说唱', '愤怒', '科幻', '暗黑'],
        keywords: ['围巾', '毛衣', '毛线', '温度', '编织', '冬日', '雪', '回家', '拥抱', '针'],
        knobs: {
            weaveMaterial: '织物质地与经纬材质',
            weaveScene: '针织背景风景主题',
            weaveWidth: '织面幅宽',
            fontSize: '字号',
        },
    },
    shadowplay: {
        name: '走马影 · Shadowplay',
        host: '七幕皮影剧场随歌词换景，暖纸灯影、叙事从容不催切',
        axes: { motion: 0.4, density: 0.5, warmth: 0.88, space: 0.42, story: 0.94 },
        energy: [0.15, 0.65],
        fit: ['古风', '叙事', '民谣', '怀旧', '离别', '时间'],
        avoid: ['电子', '科幻', '说唱'],
        keywords: ['影子', '灯', '窗', '戏剧', '故人', '戏', '月光', '故事', '红尘'],
        knobs: {
            fontSize: '字号',
        },
    },
    linebreak: {
        name: '折行 · Linebreak',
        host: '歌词依句意优雅折行，纸上插画风景随乐段缓缓转换',
        axes: { motion: 0.32, density: 0.4, warmth: 0.82, space: 0.3, story: 0.88 },
        energy: [0.1, 0.6],
        fit: ['民谣', '抒情', '自然', '治愈', '释然', '温柔', '夏天'],
        avoid: ['说唱', '愤怒', '暗黑', '科幻'],
        keywords: ['山坡', '草地', '田野', '风', '书页', '旅程', '远方', '云', '晴'],
        knobs: {
            fontSize: '字号',
        },
    },
    echomap: {
        name: '回声地图 · Echo Map',
        host: '沿等高线地形地图阅读歌词，副歌重唱时会回到同一处地标',
        axes: { motion: 0.42, density: 0.48, warmth: 0.62, space: 0.58, story: 0.86 },
        energy: [0.15, 0.72],
        fit: ['民谣', '叙事', '自然', '怀旧', '时间', '离别', '孤独'],
        avoid: ['俏皮', '庆祝', '说唱'],
        keywords: ['地图', '山谷', '航线', '坐标', '出发', '归途', '海', '路', '漂泊', '回声', '岛'],
        knobs: {
            echoMapPaper: '地形图纸质地与配色',
            echoMapTour: '等高线漫游路径节奏',
            fontSize: '字号',
        },
    },
    mist: {
        name: '雾窗 · Mist',
        host: '歌词随歌声慢慢写在起雾的雨夜车窗上，安静忧郁、极具私密氛围',
        axes: { motion: 0.28, density: 0.28, warmth: 0.52, space: 0.45, story: 0.76 },
        energy: [0.05, 0.55],
        fit: ['伤感', '孤独', '夜晚', '离别', '抒情', 'R&B', '爵士'],
        avoid: ['激昂', '庆祝', '俏皮', '说唱'],
        keywords: ['雨', '雾', '车窗', '玻璃', '霓虹', '深夜', '失眠', '公交', '地铁', '泪', '街灯'],
        knobs: {
            mistScene: '窗外雨夜场景预设',
            mistTravel: '车窗行进与景深移动速度',
            mistDrops: '玻璃水珠凝结密度',
            fontSize: '字号',
        },
    },
    hakoniwa: {
        name: '箱庭 · Hakoniwa',
        host: '十套 3D 微缩建筑生态世界（花房、雨站、月台、灯塔、雪山缆车、便利店、天文台等）',
        axes: { motion: 0.46, density: 0.62, warmth: 0.76, space: 0.96, story: 0.86 },
        energy: [0.15, 0.78],
        fit: ['动漫', '城市', '夜晚', '治愈', '怀旧', '浪漫', '自然', '孤独'],
        avoid: ['愤怒', '说唱'],
        keywords: ['站台', '便利店', '灯塔', '海崖', '花房', '雪山', '天文台', '雨夜', '街角', '船坞', '地铁', '窗户'],
        knobs: {
            hakoniwaScene: '匹配最贴合歌词意象的 3D 微缩场景世界',
            hakoniwaCamera: '运镜（narrative 随乐叙事 / orbit 环绕 / static 固定）',
            hakoniwaStyle: '画风（ink 钢笔描边偏二次元 / pbr 纯净写实）',
            hakoniwaLyricPos: '歌词位置',
            fontSize: '字号',
        },
    },
    voxelium: {
        name: '方庭 · Voxelium',
        host: '15 套体素方块微缩玻璃生态龛，带原版结构光影与情绪天气转场',
        axes: { motion: 0.5, density: 0.64, warmth: 0.7, space: 0.94, story: 0.78 },
        energy: [0.2, 0.82],
        fit: ['动漫', '俏皮', '自然', '治愈', '梦幻', '青春', '夏天', '纯音乐'],
        avoid: ['暗黑', '愤怒'],
        keywords: ['方块', '岛屿', '森林', '樱花', '雪原', '洞穴', '花园', '冒险', '城堡', '海洋', '梦'],
        knobs: {
            fontSize: '字号',
        },
    },
};

/** 未知第三方模组模式的兜底中性骨架（直到 AI 首次识读一次后被覆盖） */
export function buildNeutralProfile(modeId, label = '') {
    return {
        name: label || modeId,
        host: `扩展视觉模式「${label || modeId}」（尚未生成专属画像）`,
        axes: { motion: 0.5, density: 0.5, warmth: 0.5, space: 0.5, story: 0.5 },
        energy: [0.15, 0.9],
        fit: [],
        avoid: [],
        keywords: [],
        knobs: {},
        _skeleton: true,
    };
}
