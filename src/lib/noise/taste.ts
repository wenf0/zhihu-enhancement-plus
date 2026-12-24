// @ts-nocheck
import { menuValue, getTastePrefs as readTaste, saveTastePrefs as persistTaste } from '../storage';
import { runtime, invalidateNoise } from '../content/state';
import { syncJiebaUserDict } from './jieba';

/** 喜欢步长（噪音词 / 分类为负；价值词为正） */
export const TASTE_WORD_LIKE = 2;
export const TASTE_CAT_LIKE = 5;
export const TASTE_VALUE_LIKE = 3;
export const TASTE_LEARNED_LIKE = 1;

/** 不喜欢略强，过滤场景里负反馈更该强硬 */
export const TASTE_WORD_DISLIKE = 3;
export const TASTE_CAT_DISLIKE = 8;
export const TASTE_VALUE_DISLIKE = 4;
export const TASTE_LEARNED_DISLIKE = 2;

/** @deprecated 兼容旧引用：按不喜欢侧步长 */
export const TASTE_WORD_STEP = TASTE_WORD_DISLIKE;
export const TASTE_CAT_STEP = TASTE_CAT_DISLIKE;
export const TASTE_VALUE_STEP = TASTE_VALUE_DISLIKE;
export const TASTE_LEARNED_STEP = TASTE_LEARNED_DISLIKE;

/** 不喜欢侧略宽，避免强负反馈过早触顶 */
export const TASTE_WORD_RANGE = [-8, 14];
export const TASTE_CAT_RANGE = [-24, 32];
export const TASTE_VALUE_RANGE = [-10, 16];
export const TASTE_LEARNED_RANGE = [-8, 12];
export const TASTE_LEARNED_MIN = 2;

export const TASTE_TITLE_MUL = 1.5;
/** 已朝该方向累加越多，单次增量越小；约等于此值时减半 */
export const TASTE_DIMINISH_SPAN = 6;

/** 口味按倍数放大词库权重：明确的词点几次就到隐藏线，泛用词最多变淡。 */
const EVIDENCE_BOOST_MAX = 2.5;
const EVIDENCE_CAT_SPAN = { up: 14, down: 24 };
const EVIDENCE_WORD_SPAN = { up: 8, down: 12 };
/** 权重到这么低的是「儿子」「女子」一类泛用词，不跟着分类口味放大，免得牵连无关标题 */
const GENERIC_WEIGHT = 2;
/** 手动点过的标题实词至少算这么重，点一个就变淡，同题点中两个就隐藏 */
const MARKED_EVIDENCE = 6;
/** 只保留最近这么多张卡片的反馈 */
const TASTE_ACTION_LIMIT = 400;

export function tasteEnabled() {
    return !!menuValue('menu_noiseScore') && menuValue('menu_noiseTaste') !== false;
}

export function titleWordTagsEnabled() {
    return !!menuValue('menu_noiseScore') && menuValue('menu_titleWordTags') !== false;
}

/**
 * 评分读到的口味。
 * 喜欢 / 不感兴趣开着时整份生效。
 * 只开标题实词时仍使用词和新词，不套用分类、价值词增量。
 */
export function tasteScorePrefs() {
    if (!tasteEnabled() && !titleWordTagsEnabled()) return null;
    const prefs = getTastePrefs();
    if (tasteEnabled()) return prefs;
    return {
        words: prefs.words,
        cats: {},
        value: {},
        learned: prefs.learned,
        actions: {},
        titleMarks: prefs.titleMarks,
        clicks: 0,
    };
}

function boostOf(delta, span) {
    return delta / (delta > 0 ? span.up : span.down);
}

/** 词库里一个词此刻值多少证据 */
export function tasteEvidence(prefs, catId, word, base) {
    if (!prefs) return base;
    const boost = 1
        + (base > GENERIC_WEIGHT ? boostOf(tasteDelta(prefs.cats, catId), EVIDENCE_CAT_SPAN) : 0)
        + boostOf(tasteDelta(prefs.words, word), EVIDENCE_WORD_SPAN);
    return markedEvidence(prefs, word, base * Math.max(0, Math.min(EVIDENCE_BOOST_MAX, boost)));
}

export function markedEvidence(prefs, word, w) {
    const marks = titleWordTagsEnabled() && prefs.titleMarks;
    return marks && marks[word] ? Math.max(MARKED_EVIDENCE, w) : w;
}

export function getTastePrefs() {
    if (runtime.tasteCache) return runtime.tasteCache;
    runtime.tasteCache = readTaste();
    return runtime.tasteCache;
}

export async function saveTastePrefs(data) {
    runtime.tasteCache = data;
    refreshLearnedWords();
    syncJiebaUserDict();
    await persistTaste(data);
}

export function clampTaste(n, range) {
    return Math.max(range[0], Math.min(range[1], n));
}

export function bumpTasteEntry(map, key, field, fieldDelta, step, range) {
    const cur = map[key] || { like: 0, dislike: 0, delta: 0 };
    const next = {
        like: Math.max(0, (cur.like || 0) + (field === 'like' ? fieldDelta : 0)),
        dislike: Math.max(0, (cur.dislike || 0) + (field === 'dislike' ? fieldDelta : 0)),
        delta: clampTaste((cur.delta || 0) + step, range)
    };
    if (!next.like && !next.dislike && !next.delta) delete map[key];
    else map[key] = next;
}

/**
 * 计算本轮 delta 增量。
 * - 标题词 × TASTE_TITLE_MUL
 * - 按已有 |delta| 方向衰减
 */
export function scaleTasteStep(base, curDelta, titleHit) {
    if (!base) return 0;
    const mul = titleHit ? TASTE_TITLE_MUL : 1;
    let directed = base * mul;
    const progress = directed > 0 ? Math.max(0, curDelta || 0) : Math.max(0, -(curDelta || 0));
    directed /= 1 + progress / TASTE_DIMINISH_SPAN;
    let step = Math.round(directed);
    if (step === 0) step = directed > 0 ? 1 : -1;
    return step;
}

export function tasteActionBases(like) {
    return like
        ? {
            word: -TASTE_WORD_LIKE,
            cat: -TASTE_CAT_LIKE,
            value: TASTE_VALUE_LIKE,
            learned: -TASTE_LEARNED_LIKE,
        }
        : {
            word: TASTE_WORD_DISLIKE,
            cat: TASTE_CAT_DISLIKE,
            value: -TASTE_VALUE_DISLIKE,
            learned: TASTE_LEARNED_DISLIKE,
        };
}

const TASTE_RANGES = {
    words: TASTE_WORD_RANGE,
    cats: TASTE_CAT_RANGE,
    value: TASTE_VALUE_RANGE,
    learned: TASTE_LEARNED_RANGE,
};

/** 记下一张卡片的喜欢 / 不感兴趣，并存好每个词实际加了多少，撤销时原样退回。 */
export function applyCardAction(prefs, key, signals, action) {
    revertCardAction(prefs, key);
    const titleBoost = new Set(signals.titleWords || []);
    const bases = tasteActionBases(action === 'like');
    const steps = [];
    const learn = (map, words, base) => {
        for (const word of words) {
            const before = tasteDelta(prefs[map], word);
            const step = scaleTasteStep(base, before, map !== 'cats' && titleBoost.has(word));
            bumpTasteEntry(prefs[map], word, action, 1, step, TASTE_RANGES[map]);
            steps.push([map, word, tasteDelta(prefs[map], word) - before]);
        }
    };
    learn('words', signals.noiseWords, bases.word);
    learn('cats', signals.cats, bases.cat);
    learn('value', signals.valueWords, bases.value);
    learn('learned', signals.learned, bases.learned);
    trimLearnedMap(prefs.learned);
    prefs.actions[key] = action;
    prefs.steps[key] = steps;
    prefs.clicks += 1;
    for (const old of Object.keys(prefs.actions).slice(0, -TASTE_ACTION_LIMIT)) {
        delete prefs.actions[old];
        delete prefs.steps[old];
    }
}

export function revertCardAction(prefs, key) {
    const action = prefs.actions[key];
    if (!action) return false;
    for (const [map, word, step] of prefs.steps[key] || []) {
        // 用户可能已在设置页删掉这个词
        if (!prefs[map][word]) continue;
        bumpTasteEntry(prefs[map], word, action, -1, -step, TASTE_RANGES[map]);
    }
    delete prefs.actions[key];
    delete prefs.steps[key];
    prefs.clicks = Math.max(0, prefs.clicks - 1);
    return true;
}

function trimLearnedMap(learned) {
    const learnedKeys = Object.keys(learned || {});
    if (learnedKeys.length <= 200) return;
    learnedKeys.sort((a, b) => {
        const x = learned[a];
        const y = learned[b];
        return (Math.abs(x.delta || 0) + (x.like || 0) + (x.dislike || 0))
            - (Math.abs(y.delta || 0) + (y.like || 0) + (y.dislike || 0));
    }).slice(0, learnedKeys.length - 200).forEach(k => delete learned[k]);
}

function tasteWordInLexicon(word) {
    const idx = runtime.noiseIndex;
    return !!(idx && idx.lookupNoise && idx.lookupNoise[word]);
}

function ensureTitleMarks(prefs) {
    if (!prefs.titleMarks || typeof prefs.titleMarks !== 'object') prefs.titleMarks = {};
    return prefs.titleMarks;
}

/**
 * 标题实词：点一次只给这个词记不喜欢，再点一次按当时的步长撤回。
 * 不改分类、价值词、卡片隐藏，也不动「不感兴趣」写下的其它增量。
 */
export function toggleTitleWord(word) {
    const key = String(word || '').toLowerCase().trim();
    if (!key) return null;
    const prefs = getTastePrefs();
    if (!prefs.words || typeof prefs.words !== 'object') prefs.words = {};
    if (!prefs.learned || typeof prefs.learned !== 'object') prefs.learned = {};
    const marks = ensureTitleMarks(prefs);
    const mark = marks[key];
    if (mark) {
        const map = mark.lexicon ? prefs.words : prefs.learned;
        const range = mark.lexicon ? TASTE_WORD_RANGE : TASTE_LEARNED_RANGE;
        if (map && map[key]) {
            bumpTasteEntry(map, key, 'dislike', -(Number(mark.fieldDelta) || 0), -(Number(mark.step) || 0), range);
        }
        delete marks[key];
        return { key, on: false, lexicon: !!mark.lexicon };
    }
    const inLex = tasteWordInLexicon(key);
    let step = 0;
    let fieldDelta = 1;
    if (inLex) {
        const cur = prefs.words[key] ? Number(prefs.words[key].delta) || 0 : 0;
        step = scaleTasteStep(TASTE_WORD_DISLIKE, cur, true);
        bumpTasteEntry(prefs.words, key, 'dislike', fieldDelta, step, TASTE_WORD_RANGE);
    } else {
        const cur = prefs.learned[key] ? Number(prefs.learned[key].delta) || 0 : 0;
        step = scaleTasteStep(TASTE_LEARNED_DISLIKE, cur, true);
        const have = ((prefs.learned[key] && prefs.learned[key].like) || 0) + ((prefs.learned[key] && prefs.learned[key].dislike) || 0);
        fieldDelta = have >= TASTE_LEARNED_MIN ? 1 : TASTE_LEARNED_MIN;
        bumpTasteEntry(prefs.learned, key, 'dislike', fieldDelta, step, TASTE_LEARNED_RANGE);
        trimLearnedMap(prefs.learned);
        if (!prefs.learned[key]) return { key, on: false, lexicon: false };
    }
    marks[key] = { step, fieldDelta, lexicon: inLex };
    return { key, on: true, lexicon: inLex };
}

export function titleWordDisliked(word) {
    const key = String(word || '').toLowerCase();
    if (!key) return false;
    const marks = getTastePrefs().titleMarks;
    return !!(marks && marks[key]);
}

export function tasteDelta(map, key) {
    const item = map && map[key];
    return item ? Number(item.delta) || 0 : 0;
}

/**
 * 至少出现两次的新词才写进结巴词典，免得一次切错就一直跟着错。
 * 标题实词点一次会记 TASTE_LEARNED_MIN 次好让分数立刻生效，这里仍只算一次。
 */
function learnedDictWords(prefs) {
    const marks = prefs.titleMarks || {};
    return Object.keys(prefs.learned || {}).filter(word => {
        const item = prefs.learned[word];
        const mark = marks[word];
        const extra = mark && !mark.lexicon ? Math.max(0, mark.fieldDelta - 1) : 0;
        return (item.like || 0) + (item.dislike || 0) - extra >= TASTE_LEARNED_MIN;
    });
}

export function refreshLearnedWords() {
    runtime.learnedWords = (tasteEnabled() || titleWordTagsEnabled())
        ? learnedDictWords(getTastePrefs())
        : [];
}
