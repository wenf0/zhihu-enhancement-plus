// @ts-nocheck
import { runtime } from '../content/state';
import { NOISE_WEIGHTS, NOISE_HIDE, NOISE_DEMOTE, NOISE_EVIDENCE_SPAN, COMMON_TITLE_WORDS } from './const';
import { getActiveLexicon } from './lexicon';
import { noiseCatsOff } from '../storage';
import { tasteDelta, tasteScorePrefs, tasteEvidence, markedEvidence, refreshLearnedWords, TASTE_LEARNED_MIN } from './taste';
import {
    noiseHas, noiseTokenSet, jiebaTagTokens, canLearnJiebaToken, cutNoiseTokens, syncJiebaUserDict
} from './jieba';

export function compileNoiseIndex() {
    if (runtime.noiseIndex) return runtime.noiseIndex;
    const lex = getActiveLexicon();
    const off = noiseCatsOff();
    const cats = [];
    for (const cat of Object.keys(lex.cats).map(id => lex.cats[id])) {
        if (off.has(cat.id)) continue;
        const words = Object.keys(cat.words).map(k => ({
            k: k.toLowerCase(),
            w: cat.words[k],
            len: k.length
        })).sort((a, b) => b.len - a.len);
        cats.push({
            id: cat.id,
            name: cat.name,
            c: cat.c,
            excludes: (cat.excludes || []).map(x => x.toLowerCase()),
            words
        });
    }
    const toPairs = map => Object.keys(map).map(k => ({ k: k.toLowerCase(), w: map[k] }));
    const emotion = toPairs(lex.emotion);
    const controversy = (lex.controversy || []).map(x => String(x).toLowerCase());
    const clickbait = (lex.clickbait || []).map(x => String(x).toLowerCase());
    const value = toPairs(lex.value);
    const lookupNoise = Object.create(null);
    const lookupValue = Object.create(null);
    let maxTermLen = 2;
    const putNoise = (word, catId) => {
        const k = String(word || '').toLowerCase();
        if (!k) return;
        if (k.length > maxTermLen) maxTermLen = k.length;
        const cur = lookupNoise[k] || { cats: [] };
        if (catId && !cur.cats.includes(catId)) cur.cats.push(catId);
        lookupNoise[k] = cur;
    };
    for (const cat of cats) {
        for (const item of cat.words) putNoise(item.k, cat.id);
    }
    for (const item of emotion) putNoise(item.k, '');
    for (const word of controversy) putNoise(word, '');
    for (const word of clickbait) putNoise(word, '');
    for (const item of value) {
        lookupValue[item.k] = 1;
        if (item.k.length > maxTermLen) maxTermLen = item.k.length;
    }
    runtime.noiseIndex = {
        cats,
        emotion,
        controversy,
        clickbait,
        value,
        lookupNoise,
        lookupValue,
        maxTermLen
    };
    refreshLearnedWords();
    syncJiebaUserDict();
    return runtime.noiseIndex;
}

export function scoreText(raw) {
    if (!raw) {
        return {
            final: 0, K: 0, C: 0, E: 0, S: 0, B: 0, V: 0, kRaw: 0,
            hits: { words: [], cats: [], emotion: [], controversy: [], clickbait: [], value: [], learned: [] },
            winningCat: '', winningCatId: '', exclude: ''
        };
    }
    const text = String(raw).toLowerCase();
    const idx = compileNoiseIndex();
    const prefs = tasteScorePrefs();
    const tokenSet = noiseTokenSet(text);
    const has = term => noiseHas(text, term, tokenSet);
    /** 同一个词可能同时属于几个分类，只按最大的一份计。 */
    const evidence = Object.create(null);
    const addEvidence = (word, w) => {
        if (w > (evidence[word] || 0)) evidence[word] = w;
    };
    let bestC = 0;
    let winningCat = '';
    let winningCatId = '';
    let exclude = '';
    const wordHits = [];
    const catHits = [];

    for (const cat of idx.cats) {
        let longHits = 0;
        const local = [];
        for (const item of cat.words) {
            if (item.len < 2) continue;
            if (has(item.k)) {
                longHits += 1;
                const w = tasteEvidence(prefs, cat.id, item.k, item.w);
                local.push({ word: item.k, w, cat: cat.name, source: 'cat' });
            }
        }
        if (longHits) {
            for (const item of cat.words) {
                if (item.len >= 2) continue;
                if (has(item.k)) {
                    const w = tasteEvidence(prefs, cat.id, item.k, item.w * 0.35);
                    local.push({ word: item.k, w, cat: cat.name, source: 'char' });
                }
            }
            let c = cat.c + (prefs ? tasteDelta(prefs.cats, cat.id) : 0);
            const hitEx = cat.excludes.find(ex => has(ex)) || '';
            if (hitEx) {
                c *= 0.35;
                for (const item of local) item.w *= 0.35;
            }
            c = Math.max(0, c);
            if (c > bestC) {
                bestC = c;
                winningCat = cat.name;
                winningCatId = cat.id || '';
                exclude = hitEx;
            }
            for (const item of local) addEvidence(item.word, item.w);
            wordHits.push(...local);
            catHits.push({ word: cat.name, w: c, exclude: hitEx });
        }
    }

    const learnedHits = [];
    if (prefs && prefs.learned) {
        for (const word of Object.keys(prefs.learned)) {
            const item = prefs.learned[word];
            if (!item || !has(word)) continue;
            if ((item.like || 0) + (item.dislike || 0) < TASTE_LEARNED_MIN) continue;
            const d = markedEvidence(prefs, word, Number(item.delta) || 0);
            if (!d) continue;
            learnedHits.push({ word, w: d, cat: '口味新词', source: 'learned' });
            if (d > 0) addEvidence(word.toLowerCase(), d);
        }
    }

    // 「直播带货」命中时，里面的「带货」不再重复计
    const evidenceWords = Object.keys(evidence);
    const kRaw = evidenceWords
        .filter(word => !evidenceWords.some(other => other !== word && other.includes(word) && evidence[other] >= evidence[word]))
        .reduce((sum, word) => sum + evidence[word], 0);
    const K = 100 * (1 - Math.exp(-kRaw / NOISE_EVIDENCE_SPAN));

    const emotion = [];
    let eSum = 0;
    for (const item of idx.emotion) {
        if (has(item.k)) {
            const w = Math.max(0, item.w + (prefs ? tasteDelta(prefs.words, item.k) : 0));
            eSum += w;
            emotion.push({ word: item.k, w });
        }
    }
    const E = Math.min(25, eSum);

    const controversy = [];
    let sRaw = 0;
    for (const word of idx.controversy) {
        if (has(word)) {
            controversy.push(word);
            sRaw += Math.max(0, 6 + (prefs ? tasteDelta(prefs.words, word) : 0));
        }
    }
    const S = Math.min(30, sRaw);

    const clickbait = [];
    let bRaw = 0;
    for (const word of idx.clickbait) {
        if (has(word)) {
            clickbait.push(word);
            bRaw += Math.max(0, 5 + (prefs ? tasteDelta(prefs.words, word) : 0));
        }
    }
    const B = Math.min(25, bRaw);

    const value = [];
    let V = 0;
    for (const item of idx.value) {
        if (has(item.k)) {
            const w = Math.max(0, item.w + (prefs ? tasteDelta(prefs.value, item.k) : 0));
            V += w;
            value.push({ word: item.k, w });
        }
    }
    for (const item of learnedHits) {
        if (item.w < 0) V += Math.abs(item.w);
    }
    V = Math.min(50, V);

    const noise = NOISE_WEIGHTS.k * K + NOISE_WEIGHTS.c * bestC + NOISE_WEIGHTS.e * E + NOISE_WEIGHTS.s * S + NOISE_WEIGHTS.b * B;
    const final = Math.max(0, Math.min(100, noise - NOISE_WEIGHTS.v * V));
    return {
        final, K, C: bestC, E, S, B, V, kRaw,
        hits: { words: wordHits, cats: catHits, emotion, controversy, clickbait, value, learned: learnedHits },
        winningCat, winningCatId, exclude
    };
}

export function scoreFeedNoise(title, body) {
    const titleScore = scoreText(title);
    const bodyScore = scoreText(String(body || '').slice(0, 280));
    const final = Math.max(titleScore.final, titleScore.final * 0.72 + bodyScore.final * 0.28);
    return { final, titleScore, bodyScore };
}

export function noiseTint(score) {
    const s = Math.max(0, Math.min(100, Number(score) || 0));
    if (s <= NOISE_DEMOTE) return (s / NOISE_DEMOTE) * 0.38;
    if (s < NOISE_HIDE) return 0.38 + (s - NOISE_DEMOTE) / (NOISE_HIDE - NOISE_DEMOTE) * 0.32;
    return 0.7 + (s - NOISE_HIDE) / (100 - NOISE_HIDE) * 0.3;
}

/** 标题说的才是主题。标题里没有可记的词，才看摘要。 */
export function collectTasteSignals(title, body) {
    const fromTitle = collectSignals(title, '');
    const found = fromTitle.noiseWords.length + fromTitle.valueWords.length + fromTitle.learned.length;
    return found || !body ? fromTitle : collectSignals(title, body);
}

function collectSignals(title, body) {
    const idx = compileNoiseIndex();
    const titleText = String(title || '').toLowerCase();
    const bodyText = String(body || '').toLowerCase();
    const mixed = (titleText + '\n' + bodyText).trim();
    const tokenSet = noiseTokenSet(mixed);
    const titleSet = noiseTokenSet(titleText);
    const noiseWords = new Set();
    const valueWords = new Set();
    const cats = new Set();
    const titleWords = new Set();
    const learned = new Set();
    if (tokenSet && idx.lookupNoise) {
        for (const tok of tokenSet) {
            if (tok.length < 2) continue;
            const meta = idx.lookupNoise[tok];
            if (meta) {
                noiseWords.add(tok);
                for (const id of meta.cats) if (id) cats.add(id);
                if (titleSet && titleSet.has(tok)) titleWords.add(tok);
            }
            if (idx.lookupValue && idx.lookupValue[tok]) {
                valueWords.add(tok);
                if (titleSet && titleSet.has(tok)) titleWords.add(tok);
            }
        }
    } else {
        const { titleScore, bodyScore } = scoreFeedNoise(title, body);
        const take = score => {
            if (!score || !score.hits) return;
            for (const item of score.hits.words || []) {
                if (item.source === 'char' || !item.word) continue;
                noiseWords.add(String(item.word).toLowerCase());
            }
            for (const item of score.hits.emotion || []) {
                if (item.word) noiseWords.add(String(item.word).toLowerCase());
            }
            for (const word of score.hits.controversy || []) noiseWords.add(String(word).toLowerCase());
            for (const word of score.hits.clickbait || []) noiseWords.add(String(word).toLowerCase());
            for (const item of score.hits.value || []) {
                if (item.word) valueWords.add(String(item.word).toLowerCase());
            }
            if (score.winningCatId) cats.add(score.winningCatId);
        };
        take(titleScore);
        take(bodyScore);
    }
    const tagged = jiebaTagTokens(mixed);
    const candidates = tagged.length
        ? tagged.filter(item => canLearnJiebaToken(item.word, item.tag)).map(item => item.word)
        : [...(cutNoiseTokens(mixed) || [])].filter(word => canLearnJiebaToken(word, ''));
    for (const word of candidates) {
        if (idx.lookupNoise && idx.lookupNoise[word]) continue;
        if (idx.lookupValue && idx.lookupValue[word]) continue;
        if (COMMON_TITLE_WORDS.has(word)) continue;
        learned.add(word);
        if (titleSet && titleSet.has(word)) titleWords.add(word);
    }
    const learnedList = [...learned].sort((a, b) => {
        const ta = titleWords.has(a) ? 1 : 0;
        const tb = titleWords.has(b) ? 1 : 0;
        return tb - ta || b.length - a.length;
    }).slice(0, 24);
    return {
        noiseWords: [...noiseWords],
        valueWords: [...valueWords],
        cats: [...cats],
        learned: learnedList,
        titleWords: [...titleWords]
    };
}
