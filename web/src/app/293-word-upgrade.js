/* ============================================================
 * 293-word-upgrade.js — 行级歌词自动升级成真逐字（todos #12 开关2）
 *
 * 当前歌词只有行级时间戳、且用户开了 autoUpgradeWordLyrics 时：
 * 从其他音源借用可核对的逐字时间，保留本源的文字、分行与行起点。
 *
 * ★ 为什么放在这里而不是各歌词加载点：和约束 17（逐字兜底）、约束 18（频谱对齐）
 *   同一个理由——renderLyrics 是 23 个调用点的唯一咽喉，接在这里一次覆盖全部来源。
 * ★ 为什么不直接复用 probeLyricSourcesAvailability 的结果：那个函数是给
 *   「选择歌词来源」弹窗用的，返回的 isWord 只说"有没有逐字"，不说"是不是这首歌"。
 *   自动替换必须过 lyricMatchRate 这道文本核对，否则会把另一首歌的节拍贴过来——
 *   那比没有逐字糟得多。
 * ============================================================ */
import { alignWordCandidate, graftWordTiming, hasRealWordTiming, lyricMatchRate } from '../parsers/lyricMatch.js';
import { WORD_UPGRADE_MIN_COVERAGE, WORD_UPGRADE_MIN_LINES, WORD_UPGRADE_MIN_MATCH_RATE, orderWordCandidateSources, wordUpgradeWanted } from '../config/wordPerChar.js';
import { selfhostEnabled } from './selfhost-runtime.js';
import { platformKeyOf } from '../services/playSource.js';
import { lyricOrigin } from './40-playback-state.js';
import { isInstrumentalTrack } from '../core/spectralEmotion.js';
import { logCatch, logInfo } from '../services/log.js';

const TAG = 'wordUpgrade';
/* 优先序的**基线**，不是最终顺序：真正试之前会按「本机自建 vendor 是否可用」重排
   （见 pickWordSource 里的 orderWordCandidateSources）。酷狗 KRC 仍是并列首选，
   但没登录酷狗而登录了 QQ 时，QQ 就该排在它前面——用户实测指出这点。 */
const CANDIDATE_SOURCES = ['kugou', 'tencent', 'netease', 'kuwo', 'amll', 'lrclib'];
/* 等歌词区稳定再动手：切歌瞬间还在渲染，此时换整份歌词会看见闪跳 */
const UPGRADE_DELAY_MS = 2500;
/* 每首歌只试一次。没有这个集合就是死循环：
   替换 → renderLyrics → 又触发升级 → 又替换（约束 18 的 _alignTried 同一个教训） */
const TRIED_CAP = 200;
const _tried = new Set();
/* 按标题记一份已排期的歌：songKey 里的 id/source 在 boot 恢复/取链补全时会漂移，
   标题不会（见 maybeUpgradeToWordLyrics 内的同标题去重注释） */
const _triedByTitle = new Set();
/* 渐进兜底的文本匹配率底线：字流双向覆盖(coverage / revCoverage)才是跨平台断句差异的硬指标 */
const WORD_UPGRADE_LOOSE_MATCH_RATE = Math.min(WORD_UPGRADE_MIN_MATCH_RATE, 0.45);
const WORD_UPGRADE_MIN_REV_COVERAGE = 0.78;
/* 已排期但还没开跑的歌标识与代际计数（切歌立即使旧异步作废，不阻塞新歌升级） */
let _scheduledKey = null;
let _scheduledTitle = null;
let _scheduledTimer = null;
let _upgradeGen = 0;
let _pendingUpgrade = null;

/* 开启两种自动增强时，先等平台逐字；没有匹配结果才让离线对齐兜底。 */
export function pendingWordUpgrade() {
    return _pendingUpgrade?.trackGen === globalThis.playbackGeneration
        && wordUpgradeWanted(globalThis.appSettings) ? _pendingUpgrade?.done : null;
}

function finishWordUpgrade(gen) {
    if (_pendingUpgrade?.gen !== gen) return;
    _pendingUpgrade.resolve();
    _pendingUpgrade = null;
}

/* ★ 抓词/应用两个能力由 170 注入，而不是本分片 import 170。
   20-lyrics-render → 293 → 170 → 20 会成环（ESM 能跑但求值顺序有坑），
   而且 293 作为"策略"层本就不该反向依赖具体分片。
   刻意不用 globalThis.__xxx 挂钩：那是往约束 11 禁止的方向加键。 */
let _fetchSource = null;
let _applySource = null;

export function bindSourceAccessors(fetchFn, applyFn) {
    _fetchSource = typeof fetchFn === 'function' ? fetchFn : null;
    _applySource = typeof applyFn === 'function' ? applyFn : null;
}

function normTextKey(s) {
    return String(s || '')
        .toLowerCase()
        .replace(/\s+/g, '')
        .trim();
}

function songKey() {
    const csd = (typeof globalThis !== 'undefined' && globalThis.currentSongData) || {};
    return `${csd.source || ''}:${csd.id || csd.mid || csd.title || csd.song || ''}`;
}

function songTitleKey() {
    const csd = (typeof globalThis !== 'undefined' && globalThis.currentSongData) || {};
    const title = normTextKey(csd.title || csd.song || csd.name || '');
    const artist = normTextKey(csd.artist || csd.singer || '');
    return title ? `${title}::${artist}` : '';
}

function isSameSongTrack(snapTitleKey, snapKey) {
    const liveTitle = songTitleKey();
    if (snapTitleKey && liveTitle) {
        if (snapTitleKey === liveTitle) return true;
        // 仅主标题相同且某一侧补全了歌手名，也视为同一首歌（如加载初期 artist 尚未回填）
        const t1 = snapTitleKey.split('::')[0];
        const t2 = liveTitle.split('::')[0];
        const a1 = snapTitleKey.split('::')[1];
        const a2 = liveTitle.split('::')[1];
        if (t1 && t1 === t2 && (!a1 || !a2)) return true;
        return false;
    }
    return songKey() === snapKey;
}

function remember(key, titleKey) {
    if (_tried.size >= TRIED_CAP) _tried.clear();
    if (key) _tried.add(key);
    if (titleKey) {
        if (_triedByTitle.size >= TRIED_CAP) _triedByTitle.clear();
        _triedByTitle.add(titleKey);
    }
}

function expectedDurMs() {
    const a = typeof globalThis !== 'undefined' && globalThis.audio;
    if (a && Number.isFinite(a.duration) && a.duration > 0) return a.duration * 1000;
    const csd = (typeof globalThis !== 'undefined' && globalThis.currentSongData) || {};
    const d = Number(csd.duration) || 0;
    if (d > 0) return d > 10800 ? d : d * 1000;
    const iv = String(csd.interval || '').trim();
    const m = iv.match(/^(\d+):(\d{1,2})$/);
    if (m) return (parseInt(m[1], 10) * 60 + parseInt(m[2], 10)) * 1000;
    return 0;
}

/** 挑第一个「有真逐字 且 字流双向覆盖达标」的来源 */
async function pickWordSource(currentLines, myGen, trackGen) {
    if (!_fetchSource || !_applySource) return null;
    const key = songKey(), origin = lyricOrigin();
    const audioUrl = globalThis.audio?.src;
    const stale = () => myGen !== _upgradeGen || trackGen !== globalThis.playbackGeneration
        || songKey() !== key || origin !== lyricOrigin() || audioUrl !== globalThis.audio?.src
        || !wordUpgradeWanted(globalThis.appSettings) || !!globalThis.lyricSourceOverride
        || globalThis.lyrics !== currentLines || hasRealWordTiming(currentLines);
    if (stale()) return null;
    const csd = (typeof globalThis !== 'undefined' && globalThis.currentSongData) || {};
    const curSongPlat = platformKeyOf(origin?.source || csd.source || '');
    let ordered = orderWordCandidateSources(CANDIDATE_SOURCES, (platform) => {
        try {
            return selfhostEnabled(platform);
        } catch (e) {
            logCatch(TAG, e);
            return false;      // 读不到自建状态就当不可用，退回基线顺序
        }
    });
    /* 当前歌原来源已经给过行级词且未覆盖源时，把它排在其余主力逐字源（酷狗/QQ/网易云）之后、外网 AMLL 之前 */
    const PRIMARY_WORD_SOURCES = new Set(['kugou', 'tencent', 'netease']);
    if (curSongPlat && PRIMARY_WORD_SOURCES.has(curSongPlat) && ordered.includes(curSongPlat)) {
        const rest = ordered.filter(s => s !== curSongPlat);
        const lastPrimaryIdx = rest.reduce((mx, s, idx) => (PRIMARY_WORD_SOURCES.has(s) ? idx : mx), -1);
        rest.splice(lastPrimaryIdx + 1, 0, curSongPlat);
        ordered = rest;
    }
    const durMs = expectedDurMs();
    const instCheck = isInstrumentalTrack({ songData: csd, lyrics: currentLines });
    if (instCheck.isInstrumental) {
        logInfo(TAG, `[WordUpgrade] 检测到纯音乐/伴奏（${instCheck.reason}），禁止自动替换逐字歌词`);
        return null;
    }
    const nonEmptyChars = currentLines.reduce((acc, l) => acc + String((l && (l.original || l.text)) || '').replace(/\s+/g, '').length, 0);
    if (currentLines.length < 4 || (currentLines.length < WORD_UPGRADE_MIN_LINES && nonEmptyChars < 45)) {
        logInfo(TAG, `[WordUpgrade] 当前歌词只有 ${currentLines.length} 行（${nonEmptyChars}字），样本太小不自动换`);
        return null;
    }
    logInfo(TAG, `[WordUpgrade] 候选顺序：${ordered.join(' → ')}`);
    for (const src of ordered) {
        if (stale()) return null;
        let parts;
        try {
            parts = await _fetchSource(src, {
                referenceLines: currentLines,
                requireWordTiming: true,
                durationSec: durMs > 0 ? durMs / 1000 : 0,
                skipExtraTrans: true,
            });
        } catch (e) {
            logCatch(TAG, e);
            continue;                       /* 这个源挂了继续下一个，不影响当前播放 */
        }
        if (stale()) return null;
        const originals = (parts && parts.originals) || [];
        if (!originals.length || !hasRealWordTiming(originals)) continue;
        const { rate, coverage, revCoverage = coverage, matched, total } = lyricMatchRate(currentLines, originals);
        const reverseOk = revCoverage >= WORD_UPGRADE_MIN_REV_COVERAGE || rate >= WORD_UPGRADE_LOOSE_MATCH_RATE;
        if (coverage < WORD_UPGRADE_MIN_COVERAGE || !reverseOk) {
            logInfo(TAG, `[WordUpgrade] ${src} 有逐字但覆盖 ${(coverage * 100).toFixed(0)}% / 反向 ${(revCoverage * 100).toFixed(0)}% / 行数比 ${(rate * 100).toFixed(0)}%（${matched}/${total}），不换`);
            continue;
        }
        const candEnd = originals.reduce((mx, l) => Math.max(mx, Number(l.end) || Number(l.start) || 0), 0);
        if (durMs > 30000 && candEnd > 0) {
            const drift = Math.abs(candEnd - durMs) / durMs;
            if (drift > 0.35) {
                logInfo(TAG, `[WordUpgrade] ${src} 候选时长 ${(candEnd / 1000).toFixed(0)}s 与音频 ${(durMs / 1000).toFixed(0)}s 差 ${(drift * 100).toFixed(0)}%，疑似别的歌，不换`);
                continue;
            }
        }
        const aligned = alignWordCandidate(currentLines, parts);
        if (!aligned) continue;
        const upgraded = graftWordTiming(currentLines, aligned.originals, src);
        if (!upgraded) continue;
        if (stale()) return null;
        if (_applySource(src, { originals: upgraded }, { upgradeRate: coverage })) {
            return { src, rate, coverage };
        }
    }
    return null;
}

/**
 * renderLyrics 末尾调用。
 * @param {Array<Object>} lines 当前歌词（已过 ensureWordTiming）
 */
export function maybeUpgradeToWordLyrics(lines) {
    if (typeof window === 'undefined') return;
    if (!wordUpgradeWanted(globalThis.appSettings) || globalThis.lyricSourceOverride) return;
    if (!Array.isArray(lines) || lines.length < 2) return;
    /* 纯音乐/伴奏/仅有制作名单或纯音乐提示的曲目绝不自动跨源换逐字歌词 */
    const instGuard = isInstrumentalTrack({
        songData: typeof globalThis !== 'undefined' ? globalThis.currentSongData : null,
        lyrics: lines,
    });
    if (instGuard.isInstrumental) {
        logInfo(TAG, `[WordUpgrade] 跳过纯音乐（${instGuard.reason}）`);
        return;
    }
    /* 已经有真逐字 → 无事可做（合成行不算，见 lyricMatch.hasRealWordTiming） */
    if (hasRealWordTiming(lines)) return;
    const key = songKey();
    const titleKey = songTitleKey();
    if (!key || _tried.has(key)) return;
    if (titleKey && _triedByTitle.has(titleKey)) return;
    if (_pendingUpgrade?.trackGen === globalThis.playbackGeneration && _scheduledTimer && (_scheduledTitle && titleKey ? _scheduledTitle === titleKey : _scheduledKey === key)) return;
    if (_scheduledTimer) {
        clearTimeout(_scheduledTimer);
        _scheduledTimer = null;
    }
    finishWordUpgrade(_upgradeGen);
    const myGen = ++_upgradeGen;
    const trackGen = globalThis.playbackGeneration;
    _scheduledKey = key;
    _scheduledTitle = titleKey;
    const snapshot = lines;
    const pending = { gen: myGen, trackGen };
    pending.done = new Promise(resolve => { pending.resolve = resolve; });
    _pendingUpgrade = pending;
    _scheduledTimer = setTimeout(async () => {
        _scheduledTimer = null;
        _scheduledKey = null;
        _scheduledTitle = null;
        try {
            if (myGen !== _upgradeGen || trackGen !== globalThis.playbackGeneration
                || !isSameSongTrack(titleKey, key) || globalThis.lyricSourceOverride
                || !wordUpgradeWanted(globalThis.appSettings)) return;
            const cur = Array.isArray(globalThis.lyrics) && globalThis.lyrics.length ? globalThis.lyrics : snapshot;
            if (hasRealWordTiming(cur)) return;
            remember(songKey() || key, songTitleKey() || titleKey);
            const hit = await pickWordSource(cur, myGen, trackGen);
            if (myGen !== _upgradeGen || trackGen !== globalThis.playbackGeneration) return;
            if (hit) logInfo(TAG, `[WordUpgrade] ${hit.src} 命中，覆盖 ${(hit.coverage * 100).toFixed(0)}%`);
            else logInfo(TAG, '[WordUpgrade] 各来源都没有符合时间轴的逐字歌词');
        } catch (e) { logCatch(TAG, e); }
        finally { finishWordUpgrade(myGen); }
    }, UPGRADE_DELAY_MS);
}

/** 测试/设置页用：清掉"已尝试"记录，让当前这首歌重新走一遍升级 */
export function resetWordUpgradeTracker() {
    _tried.clear();
    _triedByTitle.clear();
    finishWordUpgrade(_upgradeGen);
    _upgradeGen++;
    if (_scheduledTimer) {
        clearTimeout(_scheduledTimer);
        _scheduledTimer = null;
    }
    _scheduledKey = null;
    _scheduledTitle = null;
}
